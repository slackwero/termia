import { useSyncExternalStore } from 'react'
import type { ExplainEvent } from '../../../shared/explain'
import type { PaletteColor } from '../../../shared/palette'
import { isSessionId, type ClaudeSession } from '../../../shared/sessions'
import { quoteForCd } from '../../../shared/shellQuote'
import type { ConsoleId, RoutesSnapshot } from '../../../shared/types'
import { dropLastOutput, getLastOutput } from '../terminal/commandOutput'
import { getTerminal } from '../terminal/registry'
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

export interface AppState {
  consoles: ConsoleState[]
  activeId: ConsoleId | null
  sidebarVisible: boolean
  sidebarView: SidebarView
  // Consola que pidió cerrarse con un comando en curso: espera confirmación.
  confirmCloseId: ConsoleId | null
  routes: RoutesSnapshot
  // Rutas que ya no existen en el disco.
  missing: Readonly<Record<string, boolean>>
  // Colores que el usuario eligió para sus favoritas, por ruta.
  colorOverrides: Readonly<Record<string, PaletteColor>>
  // Por qué no se pudo abrir la última consola, para mostrarlo.
  spawnError: string | null
  // La ventana tiene el foco y no está minimizada. Con la pestaña activa, define
  // qué consola está "a la vista" para los avisos de Claude Code.
  windowFocused: boolean
  explain: ExplainState | null
}

function overridesFrom(snapshot: RoutesSnapshot): Record<string, PaletteColor> {
  const out: Record<string, PaletteColor> = {}
  for (const f of snapshot.favorites) if (f.color) out[f.path] = f.color
  return out
}

// Tiempo que se espera después de que empieza un comando para preguntar qué
// proceso quedó en primer plano.
const PROCESS_LOOKUP_DELAY_MS = 300
const UNKNOWN_POLL_MS = 2000

let state: AppState = {
  consoles: [],
  activeId: null,
  sidebarVisible: true,
  sidebarView: 'routes',
  confirmCloseId: null,
  routes: { favorites: [], recents: [] },
  missing: {},
  colorOverrides: {},
  spawnError: null,
  windowFocused: typeof document !== 'undefined' && document.hasFocus(),
  explain: null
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
const listeners = new Set<() => void>()
let lastBusyCount = 0
let lastAttentionCount = 0

// Lo que Claude terminó en la consola que el usuario tiene a la vista ya está
// visto: no debe quedar el punto verde ni sumar al Dock.
function withActiveSeen(s: AppState): AppState {
  if (!s.windowFocused || !s.activeId) return s
  const c = s.consoles.find((x) => x.id === s.activeId)
  if (!c?.claude || c.claude.seen) return s
  const seen = consoleReducer(c, { type: 'claudeSeen' })
  return { ...s, consoles: s.consoles.map((x) => (x.id === c.id ? seen : x)) }
}

function setState(next: Partial<AppState>): void {
  state = withActiveSeen({ ...state, ...next })
  const busy = state.consoles.filter(isBusy).length
  if (busy !== lastBusyCount) {
    lastBusyCount = busy
    window.termia.app.setBusyCount(busy)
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

async function lookupProcess(id: ConsoleId): Promise<void> {
  const name = await window.termia.pty.foregroundProcess(id).catch(() => null)
  appStore.dispatch(id, { type: 'process', name })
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
      setState({ consoles: [...state.consoles, initialConsoleState(id, shellName, nonce)], activeId: id, spawnError: null })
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
    const next = consoleReducer(current, e)
    if (next === current) return
    setState({ consoles: state.consoles.map((c) => (c.id === id ? next : c)) })
    if (e.type === 'claudeStatus') {
      const visible = id === state.activeId && state.windowFocused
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

  // Abre una ruta: `cd` en la consola activa si está libre, o una consola nueva.
  openRoute(path: string, forceNew: boolean): void {
    const active = findConsole(state.activeId) ?? null
    if (routeClickAction(active, forceNew) === 'cd' && active) {
      const command = quoteForCd(path)
      if (command) {
        window.termia.pty.write(active.id, `${command}\r`)
        // La línea ya no está limpia hasta el próximo prompt: un segundo clic
        // abre otra consola en vez de mandar otro cd encima.
        appStore.dispatch(active.id, { type: 'userInput' })
        getTerminal(active.id)?.focus()
        return
      }
    }
    void appStore.addConsole(path)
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
    if (state.activeId) getTerminal(state.activeId)?.focus()
  },

  setRoutes(routes: RoutesSnapshot): void {
    setState({ routes, colorOverrides: overridesFrom(routes) })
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
    if (!explainListening) {
      explainListening = true
      window.termia.explain.onEvent(applyExplainEvent)
    }
    // Una explicación a la vez: la anterior se cancela aquí, sin depender del proceso principal.
    if (state.explain?.status === 'running' && state.explain.requestId) {
      window.termia.explain.cancel(state.explain.requestId)
    }
    const seq = ++explainSeq
    earlyExplainEvents.clear()
    const commandLine = last.commandLine ?? ''
    setState({ explain: { consoleId: id, commandLine, requestId: null, status: 'running', text: '' } })
    try {
      const requestId = await window.termia.explain.start({
        commandLine,
        exitCode: last.exitCode,
        cwd: c.cwd,
        output: getLastOutput(id) ?? ''
      })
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
      const message = err instanceof Error ? err.message : String(err)
      setState({
        explain: {
          consoleId: id,
          commandLine,
          requestId: null,
          status: 'error',
          text: message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
        }
      })
    }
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

  // Saca la pestaña. Sin pestañas, se cierra la ventana y con ella la app.
  removeConsole(id: ConsoleId): void {
    const index = state.consoles.findIndex((c) => c.id === id)
    if (index === -1) return
    const consoles = state.consoles.filter((c) => c.id !== id)
    let activeId = state.activeId
    if (activeId === id) activeId = consoles[Math.min(index, consoles.length - 1)]?.id ?? null
    const confirmCloseId = state.confirmCloseId === id ? null : state.confirmCloseId
    dropLastOutput(id)
    pendingCommands.delete(id)
    if (state.explain?.consoleId === id) appStore.closeExplain()
    setState({ consoles, activeId, confirmCloseId })
    if (consoles.length === 0) window.termia.app.closeWindow()
  },

  // Lee el foco real de la ventana. Al arrancar, el evento focus puede llegar
  // antes de que la interfaz lo escuche.
  syncWindowFocus(): void {
    appStore.setWindowFocused(document.hasFocus() && document.visibilityState === 'visible')
  },

  setWindowFocused(focused: boolean): void {
    if (focused === state.windowFocused) return
    setState({ windowFocused: focused })
    if (focused && state.activeId) void appStore.refreshGit(state.activeId, { fresh: true })
  },

  activate(id: ConsoleId): void {
    if (!state.consoles.some((c) => c.id === id)) return
    setState({ activeId: id })
    void appStore.refreshGit(id, { fresh: true })
  },

  activateIndex(index: number): void {
    const target = state.consoles[index]
    if (!target) return
    setState({ activeId: target.id })
    void appStore.refreshGit(target.id, { fresh: true })
  },

  activateRelative(step: number): void {
    const count = state.consoles.length
    if (count === 0) return
    const index = state.consoles.findIndex((c) => c.id === state.activeId)
    const target = state.consoles[(index + step + count) % count]
    if (!target) return
    setState({ activeId: target.id })
    void appStore.refreshGit(target.id, { fresh: true })
  },

  toggleSidebar(): void {
    setState({ sidebarVisible: !state.sidebarVisible })
  },

  // Un segundo clic en la vista que ya se ve oculta la barra, como en VS Code.
  showView(v: SidebarView): void {
    if (state.sidebarVisible && state.sidebarView === v) setState({ sidebarVisible: false })
    else setState({ sidebarVisible: true, sidebarView: v })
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
