import { useSyncExternalStore } from 'react'
import type { ExplainEvent } from '../../../shared/explain'
import { assignProjectColors, colorForProject, type PaletteColor } from '../../../shared/palette'
import { isSessionId, type ClaudeSession } from '../../../shared/sessions'
import { quoteForCd, quotePath } from '../../../shared/shellQuote'
import type { ConsoleId, RoutesSnapshot } from '../../../shared/types'
import { DEFAULT_SETTINGS, type SettingsPatch, type SettingsSnapshot } from '../../../shared/settings'
import type { ClaudeResume, RestorePlan } from '../../../shared/layout'
import { dropLastOutput, getLastOutput } from '../terminal/commandOutput'
import { getTerminal, setIntro } from '../terminal/registry'
import { layoutReportOf } from './layoutReport'
import { claudeAlert, claudeNotice, needsAttention } from './claude'
import {
  canExplain,
  canUnloadSecrets,
  consoleReducer,
  initialConsoleState,
  isBusy,
  routeClickAction,
  type ConsoleEvent,
  type ConsoleState
} from './consoleState'

// La explicación de Claude que muestra el panel sobre la barra de estado.
export interface ExplainState {
  consoleId: ConsoleId
  commandLine: string
  // Se conoce cuando start responde; hasta entonces es null.
  requestId: string | null
  status: 'running' | 'done' | 'error'
  // La explicación (done) o el motivo del fallo (error).
  text: string
}

export type SidebarView = 'consoles' | 'routes' | 'gitlab' | 'sessions' | 'ports' | 'system'

export type EditorId = string

// Un archivo abierto en una pestaña de editor: `rel` es relativa a `root`, la
// raíz del proyecto desde el que se abrió.
export interface EditorTab {
  id: EditorId
  root: string
  rel: string
  dirty: boolean
  // El log de un job de GitLab, de solo lectura: no es un archivo (root vacío,
  // rel es el título) y no se guarda al cerrar TermIA.
  log?: CiLog
}

// El nombre de la pestaña: el del archivo, o el título entero de un log (el
// nombre de un job puede traer «/»).
export function editorTabName(editor: EditorTab): string {
  return editor.log ? editor.rel : editor.rel.split('/').pop() || editor.rel
}

export interface CiLog {
  projectId: number
  jobId: number
  // null mientras baja
  text: string | null
  error: string | null
  // el job en GitLab, si se conoce
  url?: string | null
}

// Una pestaña de la tira: consola o editor.
export type TabRef = { kind: 'console'; id: ConsoleId } | { kind: 'editor'; id: EditorId } | { kind: 'settings' }

export type ToolsView = 'explorer' | 'search'

// Dónde poner el cursor en un archivo: la línea (desde 1) y, si se conocen, las
// columnas de lo que queda seleccionado, en unidades de JS (UTF-16).
export interface EditorPosition {
  line: number
  from?: number
  to?: number
}

// Un pedido de mostrar una posición en un editor (por ejemplo, una coincidencia
// de la búsqueda). Cada pedido lleva un número nuevo: el editor aplica cada uno
// una sola vez, aunque se repita la misma posición.
export interface EditorReveal {
  id: EditorId
  at: EditorPosition
  seq: number
}

export interface AppState {
  consoles: ConsoleState[]
  // La última consola activa. Con un editor activo sigue apuntando a ella, para
  // todo lo que necesita una consola (abrir otra a su lado, retomar sesiones…).
  activeId: ConsoleId | null
  editors: EditorTab[]
  // Todas las pestañas, consolas y editores, en el orden de la tira.
  tabOrder: TabRef[]
  // Con un editor activo, la pestaña activa es ese editor y ninguna consola
  // está a la vista.
  activeEditorId: EditorId | null
  // Editor con cambios sin guardar que pidió cerrarse: espera confirmación.
  confirmCloseEditorId: EditorId | null
  editorReveal: EditorReveal | null
  toolsPanel: { visible: boolean; view: ToolsView }
  sidebarVisible: boolean
  sidebarView: SidebarView
  // Consola que pidió cerrarse con un comando en curso: espera confirmación.
  confirmCloseId: ConsoleId | null
  routes: RoutesSnapshot
  // Rutas que ya no existen en el disco.
  missing: Readonly<Record<string, boolean>>
  // Colores que el usuario eligió para sus proyectos y favoritas, por ruta.
  colorOverrides: Readonly<Record<string, PaletteColor>>
  // El color de cada proyecto abierto (en consolas o editores), sin que dos
  // compartan color mientras alcance la paleta. Ver projectColorOf.
  projectColors: Readonly<Record<string, PaletteColor>>
  // Por qué no se pudo abrir la última consola, para mostrarlo.
  spawnError: string | null
  // La ventana tiene el foco y no está minimizada. Con la pestaña activa, define
  // qué consola está "a la vista" para los avisos de Claude Code.
  windowFocused: boolean
  explain: ExplainState | null
  // La pestaña Configuración es la activa. Mientras lo es, activeEditorId es null y
  // activeId recuerda la última consola.
  settingsActive: boolean
  // Los ajustes de la pestaña Configuración (los manda el proceso principal).
  settings: SettingsSnapshot
}

// Los colores elegidos: los de proyectos guardados aparte y los de las
// favoritas, que mandan si una ruta tiene los dos.
function overridesFrom(snapshot: RoutesSnapshot): Record<string, PaletteColor> {
  const out: Record<string, PaletteColor> = { ...snapshot.colors }
  for (const f of snapshot.favorites) if (f.color) out[f.path] = f.color
  return out
}

// Tiempo que se espera después de que empieza un comando para preguntar qué
// proceso quedó en primer plano.
const PROCESS_LOOKUP_DELAY_MS = 300
const UNKNOWN_POLL_MS = 2000

// El panel de herramientas se recuerda entre sesiones: si estaba abierto y en
// qué pestaña. Sin almacenamiento (o con algo inválido), arranca cerrado.
const TOOLS_VIEW_KEY = 'termia.toolsView'

function loadToolsPanel(): { visible: boolean; view: ToolsView } {
  try {
    const raw: unknown = JSON.parse(globalThis.localStorage.getItem(TOOLS_VIEW_KEY) ?? 'null')
    if (raw && typeof raw === 'object') {
      const o = raw as { visible?: unknown; view?: unknown }
      return { visible: o.visible === true, view: o.view === 'search' ? 'search' : 'explorer' }
    }
  } catch {
    // Sin almacenamiento o con algo ilegible: se usa el estado inicial.
  }
  return { visible: false, view: 'explorer' }
}

function saveToolsPanel(v: { visible: boolean; view: ToolsView }): void {
  try {
    globalThis.localStorage.setItem(TOOLS_VIEW_KEY, JSON.stringify(v))
  } catch {
    // Sin almacenamiento, dura lo que dure la ventana.
  }
}

// Cuántas veces se reabrió una consola al quedar sin pestañas (ver whenNoTabs).
const MAX_RESPAWNS = 3
const RESPAWN_WINDOW_MS = 10_000
let respawns: number[] = []

let state: AppState = {
  consoles: [],
  activeId: null,
  editors: [],
  tabOrder: [],
  activeEditorId: null,
  confirmCloseEditorId: null,
  editorReveal: null,
  toolsPanel: loadToolsPanel(),
  sidebarVisible: true,
  sidebarView: 'routes',
  confirmCloseId: null,
  routes: { favorites: [], recents: [], colors: {} },
  missing: {},
  colorOverrides: {},
  projectColors: {},
  spawnError: null,
  windowFocused: typeof document !== 'undefined' && document.hasFocus(),
  explain: null,
  settingsActive: false,
  settings: { settings: DEFAULT_SETTINGS, openAtLogin: false }
}
// Cada petición de explicación tiene un número: si el panel se cierra o se pide
// otra mientras start no responde, la respuesta tardía se descarta y se cancela.
let explainSeq = 0
let explainListening = false
// Eventos que llegaron antes de que start devolviera su requestId.
const earlyExplainEvents = new Map<string, ExplainEvent>()
// Consultas de git en curso por consola. Un pedido que llega mientras tanto no se
// pierde: queda pendiente y corre una vez al terminar la actual.
const gitInFlight = new Map<ConsoleId, { rerun: boolean; fresh: boolean }>()
// Comando que una consola recién abierta escribe en su primer prompt, una sola vez.
const pendingCommands = new Map<ConsoleId, string>()
// Reabrir las consolas: la sesión de Claude que se retomó en una consola, hasta
// que ese comando termina. Va en el informe por si TermIA se cierra antes de que
// Claude escriba su archivo de sesión.
const resumeHints = new Map<ConsoleId, { hint: ClaudeResume; started: boolean }>()
// La carpeta donde se abrió cada consola, para informarla mientras la shell no
// informa la suya.
const spawnCwds = new Map<ConsoleId, string>()
// Mientras se restaura no se informa la disposición: sería una a medio armar.
let restoring = false
let reporting = false
let lastLayoutJson: string | null = null
const listeners = new Set<() => void>()
let lastBusyCount = 0
let lastAttentionCount = 0
let lastDirtyCount = 0
let editorSeq = 0
let revealSeq = 0
// Guardar lo hace la vista del editor, que conoce el texto y su formato. Se
// registra aquí para que el menú (⌘S) y la confirmación de cierre la encuentren.
// Devuelve si guardó.
export type EditorSaver = (id: EditorId) => Promise<boolean>
let editorSaver: EditorSaver | null = null

// El último color automático de cada proyecto en esta sesión: al volver a
// abrirlo, o al quitarle el color elegido, recupera ese si está libre. Los
// elegidos no se recuerdan aquí: si no, «automático» dejaría el elegido.
const colorMemory: Record<string, PaletteColor> = {}

function sameColors(a: Readonly<Record<string, PaletteColor>>, b: Readonly<Record<string, PaletteColor>>): boolean {
  const keys = Object.keys(a)
  return keys.length === Object.keys(b).length && keys.every((k) => a[k] === b[k])
}

// Reparte los colores entre los proyectos abiertos. Los que ya tenían color van
// primero, para no cambiárselo; los nuevos, en el orden de la tira. Si nada
// cambió, projectColors conserva su referencia.
function withProjectColors(s: AppState): AppState {
  const open = new Set<string>()
  for (const t of s.tabOrder) {
    if (t.kind === 'settings') continue
    const root = t.kind === 'console' ? s.consoles.find((c) => c.id === t.id)?.project?.root : s.editors.find((e) => e.id === t.id)?.root
    if (root) open.add(root)
  }
  const kept = Object.keys(s.projectColors).filter((r) => open.has(r))
  const added = [...open].filter((r) => !(r in s.projectColors))
  const next = assignProjectColors([...kept, ...added], s.colorOverrides, colorMemory)
  for (const [root, color] of Object.entries(next)) if (!s.colorOverrides[root]) colorMemory[root] = color
  return sameColors(next, s.projectColors) ? s : { ...s, projectColors: next }
}

// El color de un proyecto: el que tiene asignado si está abierto, o si no el
// elegido o el de su hash.
export function projectColorOf(s: Pick<AppState, 'projectColors' | 'colorOverrides'>, root: string): PaletteColor {
  return s.projectColors[root] ?? colorForProject(root, s.colorOverrides)
}

// La consola que el usuario tiene a la vista: la activa, si la pestaña activa
// no es un editor y la ventana tiene el foco.
function consoleInView(s: AppState): ConsoleId | null {
  return s.windowFocused ? activeConsoleId(s) : null
}

// La consola que es la pestaña activa, o null si lo es un editor o Configuración.
// Todo lo que actúa sobre "la consola activa" (⌘K, Explicar, el foco) usa esto.
export function activeConsoleId(s: Pick<AppState, 'settingsActive' | 'activeEditorId' | 'activeId'>): ConsoleId | null {
  return s.settingsActive || s.activeEditorId !== null ? null : s.activeId
}

// Lo que Claude terminó en la consola que el usuario tiene a la vista ya está
// visto: no debe quedar el punto verde ni sumar al Dock.
function withActiveSeen(s: AppState): AppState {
  const id = consoleInView(s)
  if (!id) return s
  const c = s.consoles.find((x) => x.id === id)
  if (!c?.claude || c.claude.seen) return s
  const seen = consoleReducer(c, { type: 'claudeSeen' })
  return { ...s, consoles: s.consoles.map((x) => (x.id === c.id ? seen : x)) }
}

// Cuántas pestañas fijadas hay al principio de la tira (siempre van juntas ahí).
function pinnedCount(s: Pick<AppState, 'tabOrder' | 'consoles'>): number {
  let n = 0
  for (const t of s.tabOrder) {
    if (t.kind !== 'console' || !s.consoles.find((c) => c.id === t.id)?.pinned) break
    n++
  }
  return n
}

// La posición de la pestaña activa en la tira, o -1.
function activeTabIndex(s: AppState): number {
  if (s.settingsActive) return s.tabOrder.findIndex((t) => t.kind === 'settings')
  return s.activeEditorId !== null
    ? s.tabOrder.findIndex((t) => t.kind === 'editor' && t.id === s.activeEditorId)
    : s.tabOrder.findIndex((t) => t.kind === 'console' && t.id === s.activeId)
}

// La carpeta que muestra el panel de herramientas: la raíz del archivo del
// editor activo o, con una consola activa, la raíz de su proyecto (la del repo
// git, o su carpeta fuera de un repo), o su carpeta mientras no se resuelve.
// null si la consola todavía no informó su carpeta.
export function panelRootOf(s: AppState): string | null {
  if (s.activeEditorId !== null) {
    const e = s.editors.find((x) => x.id === s.activeEditorId)
    return e && !e.log ? e.root : null
  }
  const c = s.activeId ? s.consoles.find((x) => x.id === s.activeId) : undefined
  return c?.project?.root ?? c?.cwd ?? null
}

function setState(next: Partial<AppState>): void {
  state = withProjectColors(withActiveSeen({ ...state, ...next }))
  const busy = state.consoles.filter(isBusy).length
  if (busy !== lastBusyCount) {
    lastBusyCount = busy
    window.termia.app.setBusyCount(busy)
  }
  const dirty = state.editors.filter((e) => e.dirty).length
  if (dirty !== lastDirtyCount) {
    lastDirtyCount = dirty
    window.termia.app.setDirtyCount(dirty)
  }
  const attention = state.consoles.filter((c) => needsAttention(c.claude)).length
  if (attention !== lastAttentionCount) {
    lastAttentionCount = attention
    window.termia.app.setAttentionCount(attention)
  }
  for (const listener of listeners) listener()
}

// Cómo se nombra la consola en una notificación: su proyecto, o su carpeta.
function placeOf(c: ConsoleState): string {
  if (c.project?.name) return c.project.name
  const last = c.cwd?.split('/').filter(Boolean).pop()
  return last ?? c.shellName
}

function findConsole(id: ConsoleId | null): ConsoleState | undefined {
  return id ? state.consoles.find((c) => c.id === id) : undefined
}

function applyExplainEvent(e: ExplainEvent): void {
  const ex = state.explain
  if (!ex || ex.status !== 'running') return
  if (ex.requestId === null) {
    // start todavía no respondió: se guarda por si es el nuestro.
    earlyExplainEvents.set(e.requestId, e)
    return
  }
  if (e.requestId !== ex.requestId) return
  setState({
    explain: e.kind === 'done' ? { ...ex, status: 'done', text: e.text } : { ...ex, status: 'error', text: e.message }
  })
}

// Le informa al proceso principal la disposición de las pestañas, si cambió.
function sendLayout(): void {
  if (!reporting || restoring) return
  const hints = new Map<ConsoleId, ClaudeResume>()
  for (const [id, h] of resumeHints) hints.set(id, h.hint)
  const report = layoutReportOf(state, hints, spawnCwds)
  const json = JSON.stringify(report)
  if (json === lastLayoutJson) return
  lastLayoutJson = json
  window.termia.layout.report(report)
}

// La línea tenue que dice que la carpeta de una consola reabierta ya no existe.
function missingNotice(missing: string, opened: string): string {
  const home = window.termia.config.home
  const tilde = (p: string): string => (p === home ? '~' : home && p.startsWith(`${home}/`) ? `~${p.slice(home.length)}` : p)
  return `\x1b[2m[La carpeta ${tilde(missing)} ya no existe: la consola abrió en ${tilde(opened)}.]\x1b[0m\r\n`
}

async function lookupProcess(id: ConsoleId): Promise<void> {
  const name = await window.termia.pty.foregroundProcess(id).catch(() => null)
  appStore.dispatch(id, { type: 'process', name })
}

// Una explicación a la vez: la anterior se cancela aquí, sin depender del
// proceso principal. `start` pide la explicación y devuelve su id.
async function runExplain(consoleId: ConsoleId, commandLine: string, start: () => Promise<string>): Promise<void> {
  if (!explainListening) {
    explainListening = true
    window.termia.explain.onEvent(applyExplainEvent)
  }
  if (state.explain?.status === 'running' && state.explain.requestId) {
    window.termia.explain.cancel(state.explain.requestId)
  }
  const seq = ++explainSeq
  earlyExplainEvents.clear()
  setState({ explain: { consoleId, commandLine, requestId: null, status: 'running', text: '' } })
  try {
    const requestId = await start()
    if (seq !== explainSeq || !state.explain) {
      window.termia.explain.cancel(requestId)
      return
    }
    const early = earlyExplainEvents.get(requestId)
    earlyExplainEvents.clear()
    const running = { ...state.explain, requestId }
    if (early?.kind === 'done') setState({ explain: { ...running, status: 'done', text: early.text } })
    else if (early?.kind === 'error') setState({ explain: { ...running, status: 'error', text: early.message } })
    else setState({ explain: running })
  } catch (err) {
    if (seq !== explainSeq) return
    setState({ explain: { consoleId, commandLine, requestId: null, status: 'error', text: ipcMessage(err) } })
  }
}

// El mensaje de un error del proceso principal, sin el prefijo de Electron.
function ipcMessage(err: unknown): string {
  const message = err instanceof Error ? err.message : String(err)
  return message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
}

export const appStore = {
  getState: (): AppState => state,

  subscribe(listener: () => void): () => void {
    listeners.add(listener)
    return () => {
      listeners.delete(listener)
    }
  },

  // Abre una consola. Si la shell no arranca, el error queda en el estado para
  // mostrarlo: nunca una ventana vacía sin explicación.
  async addConsole(cwd?: string, opts: { initialCommand?: string } = {}): Promise<void> {
    try {
      const { id, shellName, nonce } = await window.termia.pty.spawn({ cols: 80, rows: 24, ...(cwd ? { cwd } : {}) })
      // Antes de que la consola exista en el estado: su primer prompt no se puede perder.
      if (opts.initialCommand) pendingCommands.set(id, opts.initialCommand)
      if (cwd) spawnCwds.set(id, cwd)
      // Una consola nueva va al final de la tira y queda activa.
      setState({
        consoles: [...state.consoles, initialConsoleState(id, shellName, nonce)],
        tabOrder: [...state.tabOrder, { kind: 'console', id }],
        activeId: id,
        activeEditorId: null,
        settingsActive: false,
        spawnError: null
      })
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      setState({ spawnError: message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') })
    }
  },

  // Retoma una sesión de Claude Code: consola nueva en su carpeta (o en la raíz
  // del proyecto activo si la sesión no trae carpeta) y, en su primer prompt,
  // `claude --resume <id>`. Un id que no es UUID no abre nada.
  async resumeSession(s: ClaudeSession): Promise<void> {
    if (!isSessionId(s.id)) return
    const cwd = s.cwd ?? findConsole(state.activeId)?.project?.root ?? undefined
    await appStore.addConsole(cwd, { initialCommand: `claude --resume ${s.id}` })
  },

  // Reabre las pestañas de la última vez: todas las consolas a la vez, y la tira
  // en el orden del plan (las fijadas primero), sin importar cuál abre antes. Si
  // no abre ninguna y no queda otra pestaña, una consola en la carpeta personal.
  async restoreLayout(plan: RestorePlan): Promise<void> {
    restoring = true
    try {
      // Los colores de la última vez, para que withProjectColors los repita.
      for (const [root, color] of Object.entries(plan.colors)) colorMemory[root] = color
      const spawned = await Promise.allSettled(
        plan.tabs.map((t) => (t.kind === 'console' ? window.termia.pty.spawn({ cols: 80, rows: 24, cwd: t.cwd }) : Promise.resolve(null)))
      )
      const consoles: ConsoleState[] = []
      const editors: EditorTab[] = []
      const pinned: TabRef[] = []
      const rest: TabRef[] = []
      let active: TabRef | null = null
      let activeLost = false
      let failure: string | null = null
      plan.tabs.forEach((t, i) => {
        let ref: TabRef | null = null
        if (t.kind === 'console') {
          const r = spawned[i]
          if (r?.status === 'fulfilled' && r.value) {
            const { id, shellName, nonce } = r.value
            consoles.push({ ...initialConsoleState(id, shellName, nonce), manualName: t.name, pinned: t.pinned })
            spawnCwds.set(id, t.cwd)
            if (t.resume !== null && isSessionId(t.resume)) {
              pendingCommands.set(id, `claude --resume ${t.resume}`)
              resumeHints.set(id, { hint: { sessionId: t.resume, cwd: t.cwd }, started: false })
            }
            if (t.missing !== null) setIntro(id, missingNotice(t.missing, t.cwd))
            ref = { kind: 'console', id }
          } else if (r?.status === 'rejected') {
            failure ??= r.reason instanceof Error ? r.reason.message : String(r.reason)
          }
        } else if (t.kind === 'editor') {
          const id = `editor-${++editorSeq}`
          editors.push({ id, root: t.root, rel: t.rel, dirty: false })
          ref = { kind: 'editor', id }
        } else {
          ref = { kind: 'settings' }
        }
        if (!ref) {
          if (t.active) activeLost = true
          return
        }
        // La activa, o la que ocupa el lugar de una activa que no abrió.
        if (t.active || (activeLost && active === null)) active = ref
        ;(t.kind === 'console' && t.pinned ? pinned : rest).push(ref)
      })
      const added = [...pinned, ...rest]
      if (added.length === 0 && state.tabOrder.length === 0) {
        restoring = false
        await appStore.addConsole()
        return
      }
      const shown: TabRef | null = active ?? added[added.length - 1] ?? null
      const firstConsole = consoles[0]?.id ?? state.activeId
      setState({
        consoles: [...state.consoles, ...consoles],
        editors: [...state.editors, ...editors],
        tabOrder: [...state.tabOrder, ...added],
        activeId: shown?.kind === 'console' ? shown.id : firstConsole,
        activeEditorId: shown?.kind === 'editor' ? shown.id : null,
        settingsActive: shown?.kind === 'settings',
        spawnError: failure === null ? null : String(failure).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
      })
    } finally {
      restoring = false
      sendLayout()
    }
  },

  // Desde ahora, cada cambio de la disposición se le informa al proceso principal.
  startLayoutReporting(): void {
    if (reporting) return
    reporting = true
    listeners.add(sendLayout)
    sendLayout()
  },

  dismissSpawnError(): void {
    setState({ spawnError: null })
  },

  // La shell terminó. Si salió bien, se cierra su pestaña. Si salió con error,
  // la pestaña queda abierta con el aviso, para que se pueda leer qué pasó.
  handleExit(id: ConsoleId, exitCode: number): void {
    if (exitCode === 0) {
      appStore.removeConsole(id)
      return
    }
    appStore.dispatch(id, { type: 'exited', exitCode })
    getTerminal(id)?.write(`\r\n\x1b[2m[La shell terminó con código ${exitCode}. ⌘W cierra la pestaña.]\x1b[0m\r\n`)
  },

  // Una consola nueva en la carpeta de la activa, si se conoce.
  async addConsoleNextToActive(): Promise<void> {
    await appStore.addConsole(findConsole(state.activeId)?.cwd ?? undefined)
  },

  dispatch(id: ConsoleId, e: ConsoleEvent): void {
    const current = findConsole(id)
    if (!current) return
    // La pista de Claude retomado dura hasta que termina el comando que lo retomó.
    const hint = resumeHints.get(id)
    if (hint && e.type === 'commandStart') hint.started = true
    if (hint?.started && e.type === 'commandEnd') resumeHints.delete(id)
    const next = consoleReducer(current, e)
    if (next === current) return
    setState({ consoles: state.consoles.map((c) => (c.id === id ? next : c)) })
    if (e.type === 'claudeStatus') {
      const visible = id === consoleInView(state)
      const alert = claudeAlert(current.claude, next.claude, visible)
      if (alert && next.claude) {
        window.termia.app.notifyClaude({ consoleId: id, alert, ...claudeNotice(alert, next.claude, placeOf(next)) })
      }
    }
    if (e.type === 'cwd') {
      void window.termia.projects
        .resolve(e.cwd)
        .then((project) => {
          // Solo si la consola sigue en esa carpeta.
          if (findConsole(id)?.cwd === e.cwd) appStore.dispatch(id, { type: 'project', project })
        })
        .catch(() => {})
    }
    if (e.type === 'promptStart') {
      const command = pendingCommands.get(id)
      if (command !== undefined) {
        pendingCommands.delete(id)
        window.termia.pty.write(id, `${command}\r`)
        appStore.dispatch(id, { type: 'userInput' })
      }
    }
    if (e.type === 'promptStart' || (e.type === 'project' && e.project.inRepo)) void appStore.refreshGit(id, { fresh: true })
    if (e.type === 'commandStart') setTimeout(() => void lookupProcess(id), PROCESS_LOOKUP_DELAY_MS)
    if (e.type === 'project') void window.termia.routes.touchRecent(e.project.root).catch(() => {})
  },

  // Consulta el estado de git de la consola. Nunca hay dos consultas a la vez
  // para la misma consola: un pedido durante una consulta en curso queda
  // pendiente y corre una sola vez después, fresco si alguno lo pidió así.
  async refreshGit(id: ConsoleId, opts: { fresh?: boolean } = {}): Promise<void> {
    const c = findConsole(id)
    if (!c?.cwd || !c.project?.inRepo) return
    const running = gitInFlight.get(id)
    if (running) {
      running.rerun = true
      running.fresh = running.fresh || !!opts.fresh
      return
    }
    const cwd = c.cwd
    const slot = { rerun: false, fresh: false }
    gitInFlight.set(id, slot)
    try {
      const git = await (opts.fresh ? window.termia.git.status(cwd, { fresh: true }) : window.termia.git.status(cwd))
      // Solo si la consola sigue en esa carpeta.
      if (findConsole(id)?.cwd === cwd) appStore.dispatch(id, { type: 'git', git })
    } catch {
      // Un fallo de la consulta deja el último estado conocido.
    } finally {
      gitInFlight.delete(id)
    }
    if (slot.rerun) await appStore.refreshGit(id, { fresh: slot.fresh })
  },

  // Abre una ruta en una consola nueva. Con `here` (⌘ clic), hace `cd` en la
  // consola activa si está libre; si está ocupada, también abre una nueva.
  openRoute(path: string, here: boolean): void {
    const active = findConsole(state.activeId) ?? null
    if (routeClickAction(active, !here) === 'cd' && active) {
      const command = quoteForCd(path)
      if (command) {
        window.termia.pty.write(active.id, `${command}\r`)
        // La línea ya no está limpia hasta el próximo prompt: un segundo clic
        // abre otra consola en vez de mandar otro cd encima.
        appStore.dispatch(active.id, { type: 'userInput' })
        // Con un editor o Configuración activos, el cd va a la última consola activa: se muestra.
        if (activeConsoleId(state) !== active.id) appStore.activate(active.id)
        getTerminal(active.id)?.focus()
        return
      }
    }
    void appStore.addConsole(path)
  },

  // Escribe una ruta citada en la última consola activa, sin Enter, para seguir
  // escribiendo el comando. Va como un pegado de la terminal: si la shell pidió
  // bracketed paste, la recibe como texto pegado y no como teclas. La consola
  // pasa a verse y recibe el foco. Devuelve si escribió: sin consola viva (o sin
  // su terminal) o con una ruta que no se puede citar, no.
  writePathToConsole(path: string): boolean {
    const c = findConsole(state.activeId)
    const quoted = quotePath(path)
    const term = c ? getTerminal(c.id) : undefined
    if (!c || !term || c.phase === 'exited' || quoted === null) return false
    term.paste(quoted)
    appStore.dispatch(c.id, { type: 'userInput' })
    if (activeConsoleId(state) !== c.id) appStore.activate(c.id)
    getTerminal(c.id)?.focus()
    return true
  },

  // Descarga los secretos de una consola escribiendo el comando en ella. Es un
  // texto fijo: nada de la marca ni de otro lado entra en la consola.
  unloadSecrets(id: ConsoleId): void {
    const c = findConsole(id)
    if (!c || !canUnloadSecrets(c)) return
    window.termia.pty.write(id, 'termia-secreto descargar\r')
    appStore.dispatch(id, { type: 'userInput' })
    // El foco vuelve a la consola visible: si se descargó desde la llave de una
    // pestaña inactiva, lo que se escriba después no debe ir a una consola oculta.
    // Con un editor o Configuración activos no hay consola visible: el foco no se mueve.
    const visible = activeConsoleId(state)
    if (visible) getTerminal(visible)?.focus()
  },

  setRoutes(routes: RoutesSnapshot): void {
    setState({ routes, colorOverrides: overridesFrom(routes) })
  },

  // Elige el color de un proyecto (null vuelve al automático). Se guarda, y el
  // cambio llega de vuelta por routes.onChange.
  setProjectColor(root: string, color: PaletteColor | null): void {
    void window.termia.routes.setColor(root, color).catch(() => {})
  },

  // Revisa qué rutas guardadas ya no existen.
  async checkMissing(): Promise<void> {
    const { favorites, recents } = state.routes
    const paths = [...new Set([...favorites.map((f) => f.path), ...recents.map((r) => r.path)])].slice(0, 200)
    if (paths.length === 0) return
    const exists = await window.termia.routes.exists(paths).catch(() => null)
    if (!exists) return
    const missing: Record<string, boolean> = {}
    for (const p of paths) if (exists[p] === false) missing[p] = true
    setState({ missing })
  },

  async loadRoutes(): Promise<void> {
    window.termia.routes.onChange((routes) => appStore.setRoutes(routes))
    appStore.setRoutes(await window.termia.routes.list())
    await appStore.checkMissing()
  },

  // Pide a Claude que explique el último comando fallido de la consola. Una
  // sola explicación a la vez: pedir otra reemplaza a la anterior.
  async explainLast(id: ConsoleId): Promise<void> {
    const c = findConsole(id)
    if (!c || !canExplain(c) || !c.lastCommand) return
    const last = c.lastCommand
    await runExplain(id, last.commandLine ?? '', () =>
      window.termia.explain.start({
        commandLine: last.commandLine ?? '',
        exitCode: last.exitCode,
        cwd: c.cwd,
        output: getLastOutput(id) ?? ''
      })
    )
  },

  // Pide a Claude que explique un job de CI que falló, en el mismo panel, sobre
  // la consola activa. `label` es lo que muestra el panel (job · repo).
  async explainCiJob(projectId: number, jobId: number, label: string): Promise<void> {
    const id = state.activeId
    if (!id) return
    // El panel se ve sobre la consola: si hay un editor o Configuración delante, la consola pasa al frente.
    if (state.activeEditorId !== null || state.settingsActive) appStore.activate(id)
    await runExplain(id, label, () => window.termia.gitlab.explainJob(projectId, jobId))
  },

  // Cierra el panel. Si la explicación sigue en curso, la cancela.
  closeExplain(): void {
    const ex = state.explain
    if (!ex) return
    explainSeq++
    if (ex.status === 'running' && ex.requestId) window.termia.explain.cancel(ex.requestId)
    setState({ explain: null })
  },

  // Cancela la explicación en curso y deja el panel abierto con el aviso.
  cancelExplain(): void {
    const ex = state.explain
    if (!ex || ex.status !== 'running') return
    explainSeq++
    if (ex.requestId) window.termia.explain.cancel(ex.requestId)
    setState({ explain: { ...ex, status: 'error', text: 'Cancelado.' } })
  },

  // Pide cerrar una consola. Si está ocupada, primero pide confirmación.
  async requestClose(id: ConsoleId): Promise<void> {
    const c = findConsole(id)
    if (!c) return
    let busy = isBusy(c)
    if (!busy) {
      const name = await window.termia.pty.foregroundProcess(id).catch(() => null)
      busy = !!name && name !== c.shellName
    }
    if (busy) setState({ confirmCloseId: id })
    else appStore.closeConsole(id)
  },

  confirmClose(): void {
    const id = state.confirmCloseId
    setState({ confirmCloseId: null })
    if (id) appStore.closeConsole(id)
  },

  cancelClose(): void {
    setState({ confirmCloseId: null })
  },

  // Cierra la consola: SIGHUP a su shell y fuera la pestaña.
  closeConsole(id: ConsoleId): void {
    window.termia.pty.kill(id)
    appStore.removeConsole(id)
  },

  // Saca la pestaña. Sin pestañas (ni consolas ni editores), se cierra la
  // ventana y con ella TermIA.
  removeConsole(id: ConsoleId): void {
    const index = state.consoles.findIndex((c) => c.id === id)
    if (index === -1) return
    const consoles = state.consoles.filter((c) => c.id !== id)
    const tabIndex = state.tabOrder.findIndex((t) => t.kind === 'console' && t.id === id)
    const tabOrder = state.tabOrder.filter((t) => !(t.kind === 'console' && t.id === id))
    let activeId = state.activeId
    let activeEditorId = state.activeEditorId
    let settingsActive = state.settingsActive
    if (activeId === id) {
      // La última consola activa pasa a ser una vecina entre las consolas.
      activeId = consoles[Math.min(index, consoles.length - 1)]?.id ?? null
      // Si era la pestaña activa, se activa la que queda en su lugar en la tira.
      if (activeEditorId === null && !settingsActive) {
        const next = tabOrder[Math.min(tabIndex, tabOrder.length - 1)]
        if (next?.kind === 'editor') activeEditorId = next.id
        else if (next?.kind === 'settings') settingsActive = true
        else if (next) activeId = next.id
      }
    }
    const confirmCloseId = state.confirmCloseId === id ? null : state.confirmCloseId
    dropLastOutput(id)
    pendingCommands.delete(id)
    resumeHints.delete(id)
    spawnCwds.delete(id)
    if (state.explain?.consoleId === id) appStore.closeExplain()
    setState({ consoles, tabOrder, activeId, activeEditorId, settingsActive, confirmCloseId })
    if (tabOrder.length === 0) appStore.whenNoTabs()
  },

  // Abre un archivo en una pestaña de editor, a la derecha de la activa, y la
  // activa. Si ya está abierto, activa su pestaña. `at` pide mostrar esa
  // posición (lo usa la búsqueda).
  openFile(root: string, rel: string, at?: EditorPosition): EditorId {
    const existing = state.editors.find((e) => e.root === root && e.rel === rel)
    const id = existing?.id ?? `editor-${++editorSeq}`
    const reveal = at ? { editorReveal: { id, at: { ...at }, seq: ++revealSeq } } : {}
    if (existing) {
      setState({ activeEditorId: id, settingsActive: false, ...reveal })
      return id
    }
    const tabOrder = [...state.tabOrder]
    const index = activeTabIndex(state)
    // Nunca entre las fijadas: a la derecha de la activa, o después de ellas.
    tabOrder.splice(index === -1 ? tabOrder.length : Math.max(index + 1, pinnedCount(state)), 0, { kind: 'editor', id })
    setState({ editors: [...state.editors, { id, root, rel, dirty: false }], tabOrder, activeEditorId: id, settingsActive: false, ...reveal })
    return id
  },

  // Abre el log de un job de GitLab en una pestaña de solo lectura, a la
  // derecha de la activa, y lo baja. Si ya está abierto, activa su pestaña.
  openCiLog(projectId: number, jobId: number, title: string, url: string | null = null): EditorId {
    const existing = state.editors.find((e) => e.log?.projectId === projectId && e.log.jobId === jobId)
    if (existing) {
      setState({ activeEditorId: existing.id, settingsActive: false })
      return existing.id
    }
    const id = `editor-${++editorSeq}`
    const tabOrder = [...state.tabOrder]
    const index = activeTabIndex(state)
    tabOrder.splice(index === -1 ? tabOrder.length : Math.max(index + 1, pinnedCount(state)), 0, { kind: 'editor', id })
    const log: CiLog = { projectId, jobId, text: null, error: null, url }
    setState({ editors: [...state.editors, { id, root: '', rel: title, dirty: false, log }], tabOrder, activeEditorId: id, settingsActive: false })
    const settle = (patch: Partial<CiLog>): void => {
      setState({ editors: state.editors.map((e) => (e.id === id && e.log ? { ...e, log: { ...e.log, ...patch } } : e)) })
    }
    window.termia.gitlab.jobLog(projectId, jobId).then(
      (text) => settle({ text }),
      (err: unknown) => settle({ error: ipcMessage(err) })
    )
    return id
  },

  // Fija o desfija una consola. Fijarla la lleva al final de las fijadas, al
  // principio de la tira; desfijarla la deja justo después de ellas.
  togglePin(id: ConsoleId): void {
    const c = findConsole(id)
    if (!c) return
    const consoles = state.consoles.map((x) => (x.id === id ? { ...x, pinned: !x.pinned } : x))
    const tabOrder = state.tabOrder.filter((t) => !(t.kind === 'console' && t.id === id))
    tabOrder.splice(pinnedCount({ tabOrder, consoles }), 0, { kind: 'console', id })
    setState({ consoles, tabOrder })
  },

  activateEditor(id: EditorId): void {
    if (!state.editors.some((e) => e.id === id)) return
    setState({ activeEditorId: id, settingsActive: false })
  },

  // Pide cerrar un editor. Con cambios sin guardar, primero pide confirmación.
  requestCloseEditor(id: EditorId): void {
    const editor = state.editors.find((e) => e.id === id)
    if (!editor) return
    if (editor.dirty) setState({ confirmCloseEditorId: id })
    else appStore.closeEditor(id)
  },

  cancelCloseEditor(): void {
    setState({ confirmCloseEditorId: null })
  },

  // Cierra el editor sin guardar. Si era la pestaña activa, se activa la que
  // queda en su lugar en la tira. Sin pestañas, se cierra la ventana.
  closeEditor(id: EditorId): void {
    if (!state.editors.some((e) => e.id === id)) return
    const tabIndex = state.tabOrder.findIndex((t) => t.kind === 'editor' && t.id === id)
    const tabOrder = state.tabOrder.filter((t) => !(t.kind === 'editor' && t.id === id))
    let activeId = state.activeId
    let activeEditorId = state.activeEditorId
    let settingsActive = state.settingsActive
    // La consola que pasa a verse, si el editor cerrado era el activo y le sigue una consola.
    let shown: ConsoleId | null = null
    if (activeEditorId === id) {
      const next = tabOrder[Math.min(tabIndex, tabOrder.length - 1)]
      activeEditorId = next?.kind === 'editor' ? next.id : null
      if (next?.kind === 'console') shown = activeId = next.id
      if (next?.kind === 'settings') settingsActive = true
    }
    setState({
      editors: state.editors.filter((e) => e.id !== id),
      tabOrder,
      activeId,
      activeEditorId,
      settingsActive,
      confirmCloseEditorId: state.confirmCloseEditorId === id ? null : state.confirmCloseEditorId,
      editorReveal: state.editorReveal?.id === id ? null : state.editorReveal
    })
    // Como al activarla con un clic: su estado de git se pide fresco.
    if (shown) void appStore.refreshGit(shown, { fresh: true })
    if (tabOrder.length === 0) appStore.whenNoTabs()
  },

  setEditorDirty(id: EditorId, dirty: boolean): void {
    const editor = state.editors.find((e) => e.id === id)
    if (!editor || editor.dirty === dirty) return
    setState({ editors: state.editors.map((e) => (e.id === id ? { ...e, dirty } : e)) })
  },

  setEditorSaver(saver: EditorSaver | null): void {
    editorSaver = saver
  },

  // Guarda un editor abierto. Devuelve si se guardó. Nunca falla: quien guarda
  // muestra él mismo por qué no pudo, y aquí un error es un guardado que no se hizo.
  async saveEditor(id: EditorId): Promise<boolean> {
    if (!editorSaver || !state.editors.some((e) => e.id === id)) return false
    try {
      return await editorSaver(id)
    } catch {
      return false
    }
  },

  panelRoot(): string | null {
    return panelRootOf(state)
  },

  // Lee el foco real de la ventana. Al arrancar, el evento focus puede llegar
  // antes de que la interfaz lo escuche.
  syncWindowFocus(): void {
    appStore.setWindowFocused(document.hasFocus() && document.visibilityState === 'visible')
  },

  setWindowFocused(focused: boolean): void {
    if (focused === state.windowFocused) return
    setState({ windowFocused: focused })
    // Solo la consola a la vista: con un editor activo, la oculta no se consulta.
    const shown = consoleInView(state)
    if (shown) void appStore.refreshGit(shown, { fresh: true })
  },

  // Activa una consola: deja de haber un editor activo.
  activate(id: ConsoleId): void {
    if (!state.consoles.some((c) => c.id === id)) return
    setState({ activeId: id, activeEditorId: null, settingsActive: false })
    void appStore.refreshGit(id, { fresh: true })
  },

  activateTab(tab: TabRef): void {
    if (tab.kind === 'console') appStore.activate(tab.id)
    else if (tab.kind === 'editor') appStore.activateEditor(tab.id)
    else appStore.openSettings()
  },

  // ⌘, y el engranaje: abre la pestaña Configuración a la derecha de la activa
  // (nunca entre las fijadas), o activa la que ya está.
  openSettings(): void {
    if (state.tabOrder.some((t) => t.kind === 'settings')) {
      setState({ settingsActive: true, activeEditorId: null })
      return
    }
    const tabOrder = [...state.tabOrder]
    const index = activeTabIndex(state)
    tabOrder.splice(index === -1 ? tabOrder.length : Math.max(index + 1, pinnedCount(state)), 0, { kind: 'settings' })
    setState({ tabOrder, settingsActive: true, activeEditorId: null })
  },

  // Cierra la pestaña Configuración. Si era la activa, se activa la que queda en
  // su lugar en la tira.
  closeSettings(): void {
    const tabIndex = state.tabOrder.findIndex((t) => t.kind === 'settings')
    if (tabIndex === -1) return
    const tabOrder = state.tabOrder.filter((t) => t.kind !== 'settings')
    let activeId = state.activeId
    let activeEditorId = state.activeEditorId
    let shown: ConsoleId | null = null
    if (state.settingsActive) {
      const next = tabOrder[Math.min(tabIndex, tabOrder.length - 1)]
      if (next?.kind === 'editor') activeEditorId = next.id
      if (next?.kind === 'console') shown = activeId = next.id
    }
    setState({ tabOrder, settingsActive: false, activeId, activeEditorId })
    if (shown) void appStore.refreshGit(shown, { fresh: true })
    if (tabOrder.length === 0) appStore.whenNoTabs()
  },

  // Sin pestañas (ni consolas, ni editores, ni Configuración): se cierra TermIA,
  // o, con «Cerrar la última consola cierra TermIA» apagado, se abre una consola
  // nueva en la carpeta personal.
  whenNoTabs(): void {
    if (state.settings.settings.closeOnLastTab) {
      window.termia.app.closeWindow()
      return
    }
    // Una shell que se cierra apenas abre (un .zshrc roto) no se reabre sin fin:
    // a la tercera vez en 10 s, TermIA se cierra como si el ajuste estuviera encendido.
    const now = Date.now()
    respawns = respawns.filter((t) => now - t < RESPAWN_WINDOW_MS)
    if (respawns.length >= MAX_RESPAWNS) {
      window.termia.app.closeWindow()
      return
    }
    respawns.push(now)
    void appStore.addConsole()
  },

  // Los ajustes que manda el proceso principal (al arrancar y en cada cambio).
  setSettings(s: SettingsSnapshot): void {
    setState({ settings: s })
  },

  async updateSettings(p: SettingsPatch): Promise<void> {
    try {
      appStore.setSettings(await window.termia.settings.update(p))
    } catch {
      // Un valor que el proceso principal rechaza no cambia nada: la pantalla sigue mostrando el anterior.
    }
  },

  // ⌘1…⌘9: la pestaña en esa posición de la tira, sea consola o editor.
  activateTabAt(index: number): void {
    const target = state.tabOrder[index]
    if (target) appStore.activateTab(target)
  },

  // ⇧⌘[ y ⇧⌘]: la pestaña anterior o la siguiente, dando la vuelta.
  cycleTab(delta: 1 | -1): void {
    const count = state.tabOrder.length
    if (count === 0) return
    const target = state.tabOrder[(activeTabIndex(state) + delta + count) % count]
    if (target) appStore.activateTab(target)
  },

  toggleSidebar(): void {
    setState({ sidebarVisible: !state.sidebarVisible })
  },

  // Muestra una vista sin alternar (un aviso, la barra de estado o un menú la piden).
  openView(v: SidebarView): void {
    setState({ sidebarVisible: true, sidebarView: v })
  },

  // Un segundo clic en la vista que ya se ve oculta la barra, como en VS Code.
  showView(v: SidebarView): void {
    if (state.sidebarVisible && state.sidebarView === v) setState({ sidebarVisible: false })
    else setState({ sidebarVisible: true, sidebarView: v })
  },

  // Cierra el panel de herramientas (el ✕ del panel).
  hideToolsPanel(): void {
    const next = { ...state.toolsPanel, visible: false }
    setState({ toolsPanel: next })
    saveToolsPanel(next)
  },

  toggleToolsPanel(): void {
    const next = { ...state.toolsPanel, visible: !state.toolsPanel.visible }
    setState({ toolsPanel: next })
    saveToolsPanel(next)
  },

  // Abre el panel de herramientas en esa vista. A diferencia de la barra
  // lateral, pedir la vista que ya se ve no lo oculta: ⇧⌘F siempre lo deja abierto.
  showToolsView(v: ToolsView): void {
    const next = { visible: true, view: v }
    setState({ toolsPanel: next })
    saveToolsPanel(next)
  }
}

// Sin integración de shell, el nombre de la pestaña sale del proceso en primer plano.
let polling: ReturnType<typeof setInterval> | null = null
export function startProcessPolling(): void {
  if (polling) return
  polling = setInterval(() => {
    for (const c of state.consoles) if (c.phase === 'unknown') void lookupProcess(c.id)
  }, UNKNOWN_POLL_MS)
}

// El selector debe devolver una parte del estado, no un objeto nuevo.
export function useAppState<T>(selector: (s: AppState) => T): T {
  return useSyncExternalStore(appStore.subscribe, () => selector(appStore.getState()))
}
