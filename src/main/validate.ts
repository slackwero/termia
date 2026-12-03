import { isPaletteColor, type PaletteColor } from '../shared/palette'
import { isContainerName } from '../shared/ports'
import type { ClaudeNoticeRequest } from '../shared/api'
import type { ExplainRequest } from '../shared/explain'
import { MAX_EDIT_BYTES, MAX_WATCH_DIRS, MAX_WATCH_FILES, type WatchSet } from '../shared/files'
import type { SearchRequest } from '../shared/search'
import type { ServiceAction } from '../shared/system'
import type { FavoritePatch, SpawnRequest } from '../shared/types'
import type { MusicApp, MusicCommand, MusicCommandRequest, MusicSeekRequest } from '../shared/music'
import { SETTING_KEYS, isValidSetting, type Settings, type SettingsPatch } from '../shared/settings'
import {
  MAX_REPORTED_TABS,
  MAX_TAB_NAME,
  isAbsolutePathText,
  isClaudeResume,
  isColorMap,
  isRelPathText,
  validColors,
  type LayoutReport,
  type ReportedTab
} from '../shared/layout'

// Todo lo que llega por IPC se valida aquí antes de tocar un PTY o el disco.
// Cada validador devuelve el valor ya con su tipo, o lanza.

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/
const MAX_PATH = 4096
const MAX_PTY_INPUT = 1_000_000

export class InvalidInputError extends Error {}

export function isConsoleId(x: unknown): x is string {
  return typeof x === 'string' && UUID_V4.test(x)
}

const NOTICE_ALERTS = ['blocked', 'done', 'error'] as const
const CONTROL_ALL = /[\u0000-\u001f\u007f-\u009f]/g

function noticeText(x: unknown, max: number): string {
  if (typeof x !== 'string') throw new InvalidInputError('texto de aviso inválido')
  return Array.from(x.replace(CONTROL_ALL, '')).slice(0, max).join('')
}

// Un aviso de Claude Code que pide la interfaz. Sus textos vienen, en parte, de
// lo que imprime un programa en la consola: se limpian y se cortan.
export function asClaudeNotice(x: unknown): ClaudeNoticeRequest {
  if (typeof x !== 'object' || x === null) throw new InvalidInputError('aviso inválido')
  const o = x as Record<string, unknown>
  const alert = o.alert
  if (typeof alert !== 'string' || !(NOTICE_ALERTS as readonly string[]).includes(alert)) {
    throw new InvalidInputError('tipo de aviso inválido')
  }
  return {
    consoleId: asConsoleId(o.consoleId),
    alert: alert as ClaudeNoticeRequest['alert'],
    title: noticeText(o.title, 160),
    body: noticeText(o.body, 400)
  }
}

export function asConsoleId(x: unknown): string {
  if (!isConsoleId(x)) throw new InvalidInputError('identificador de consola inválido')
  return x
}

export function asDimension(x: unknown): number {
  if (typeof x !== 'number' || !Number.isInteger(x) || x < 1 || x > 1000) {
    throw new InvalidInputError('dimensión inválida')
  }
  return x
}

export function asAbsolutePath(x: unknown): string {
  if (!isAbsolutePathText(x)) throw new InvalidInputError('ruta inválida')
  return x
}

// Ruta relativa a una raíz (puede ser vacía: la raíz misma). Que no se escape
// de la raíz lo comprueba el proceso principal al resolverla.
export function asRelPath(x: unknown): string {
  if (typeof x !== 'string' || x.length > MAX_PATH || x.includes('\0')) throw new InvalidInputError('ruta relativa inválida')
  return x
}

export function asRootPath(x: unknown): string {
  return asAbsolutePath(x)
}

// Texto del editor: hasta MAX_EDIT_BYTES (se mide en bytes, no en caracteres).
export function asEditorText(x: unknown): string {
  // Cada unidad de código ocupa al menos un byte: si hay más que el máximo, sobra sin medir.
  if (typeof x !== 'string' || x.length > MAX_EDIT_BYTES || Buffer.byteLength(x, 'utf8') > MAX_EDIT_BYTES) {
    throw new InvalidInputError('texto demasiado grande')
  }
  return x
}

const HASH = /^[0-9a-f]{64}$/

export function asOptionalHash(x: unknown): string | null {
  if (x === null) return null
  if (typeof x !== 'string' || !HASH.test(x)) throw new InvalidInputError('hash inválido')
  return x
}

export function asWatchSet(x: unknown): WatchSet {
  if (typeof x !== 'object' || x === null || Array.isArray(x)) throw new InvalidInputError('conjunto de vigilancia inválido')
  const o = x as Record<string, unknown>
  if (!Array.isArray(o.dirs) || !Array.isArray(o.files)) throw new InvalidInputError('conjunto de vigilancia inválido')
  if (o.dirs.length > MAX_WATCH_DIRS || o.files.length > MAX_WATCH_FILES) {
    throw new InvalidInputError('demasiados elementos para vigilar')
  }
  return {
    root: o.root === null ? null : asRootPath(o.root),
    dirs: o.dirs.map(asRelPath),
    files: o.files.map((f) => {
      if (typeof f !== 'object' || f === null) throw new InvalidInputError('archivo a vigilar inválido')
      const r = f as Record<string, unknown>
      return { root: asRootPath(r.root), rel: asRelPath(r.rel), hash: asOptionalHash(r.hash) }
    })
  }
}

export function asOptionalAbsolutePath(x: unknown): string | null {
  return x === null ? null : asAbsolutePath(x)
}

export function asFreshOptions(x: unknown): { fresh?: boolean } {
  if (x === undefined) return {}
  if (typeof x !== 'object' || x === null || Array.isArray(x)) throw new InvalidInputError('opciones inválidas')
  const fresh = (x as Record<string, unknown>).fresh
  if (fresh !== undefined && typeof fresh !== 'boolean') throw new InvalidInputError('opciones inválidas')
  return fresh === undefined ? {} : { fresh }
}

// Las opciones del resumen de GitLab: `fresh` y las carpetas a desplegar.
export function asOverviewOptions(x: unknown): { fresh?: boolean; expand?: string[]; regroup?: boolean } {
  if (x === undefined) return {}
  if (typeof x !== 'object' || x === null || Array.isArray(x)) throw new InvalidInputError('opciones inválidas')
  const r = x as Record<string, unknown>
  const out: { fresh?: boolean; expand?: string[]; regroup?: boolean } = asFreshOptions({ fresh: r.fresh })
  if (r.regroup !== undefined) {
    if (typeof r.regroup !== 'boolean') throw new InvalidInputError('opciones inválidas')
    out.regroup = r.regroup
  }
  if (r.expand !== undefined) {
    if (!Array.isArray(r.expand) || r.expand.length > 50 || !r.expand.every(isAbsolutePathText)) throw new InvalidInputError('opciones inválidas')
    out.expand = r.expand as string[]
  }
  return out
}

export function asGitlabId(x: unknown): number {
  if (typeof x !== 'number' || !Number.isSafeInteger(x) || x < 1) throw new InvalidInputError('identificador inválido')
  return x
}

export function asProjectPath(x: unknown): string {
  if (typeof x !== 'string' || x.length > 255 || !/^[A-Za-z0-9._-]+(?:\/[A-Za-z0-9._-]+)+$/.test(x) || x.split('/').includes('..')) {
    throw new InvalidInputError('proyecto inválido')
  }
  return x
}

export function asPtyInput(x: unknown): string {
  if (typeof x !== 'string' || x.length > MAX_PTY_INPUT) throw new InvalidInputError('entrada inválida')
  return x
}

export function asPtyBytes(x: unknown): Uint8Array {
  if (!(x instanceof Uint8Array) || x.length > MAX_PTY_INPUT) throw new InvalidInputError('entrada binaria inválida')
  return x
}

export function asNonNegativeInt(x: unknown): number {
  if (typeof x !== 'number' || !Number.isInteger(x) || x < 0) throw new InvalidInputError('número inválido')
  return x
}

const MAX_CLIPBOARD = 100_000

export function asClipboardText(x: unknown): string {
  if (typeof x !== 'string' || x.length > MAX_CLIPBOARD) throw new InvalidInputError('texto inválido')
  return x
}

const MAX_URL = 2048

// Solo enlaces web: un file:// o un esquema de otra app abierto desde un
// enlace de la consola podría ejecutar o abrir cosas que el usuario no pidió.
export function asExternalUrl(x: unknown): string {
  if (typeof x !== 'string' || x.length > MAX_URL) throw new InvalidInputError('enlace inválido')
  let url: URL
  try {
    url = new URL(x)
  } catch {
    throw new InvalidInputError('enlace inválido')
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new InvalidInputError('enlace inválido')
  return x
}

const MAX_NAME = 80
const MAX_PATHS = 200

// El color elegido para un proyecto: uno de la paleta, o null para quitarlo.
export function asColorChoice(x: unknown): PaletteColor | null {
  if (x === null) return null
  if (isPaletteColor(x)) return x
  throw new InvalidInputError('color inválido')
}

export function asFavoritePatch(x: unknown): FavoritePatch {
  if (typeof x !== 'object' || x === null) throw new InvalidInputError('cambio inválido')
  const r = x as Record<string, unknown>
  const patch: FavoritePatch = {}
  if (r.name !== undefined) {
    if (r.name === null) patch.name = null
    else if (typeof r.name === 'string' && r.name.length <= MAX_NAME && !CONTROL_CHARS.test(r.name)) {
      patch.name = r.name.trim() || null
    } else throw new InvalidInputError('nombre inválido')
  }
  if (r.color !== undefined) {
    if (r.color === null) patch.color = null
    else if (isPaletteColor(r.color)) patch.color = r.color
    else throw new InvalidInputError('color inválido')
  }
  return patch
}

export function asPathList(x: unknown): string[] {
  if (!Array.isArray(x) || x.length > MAX_PATHS) throw new InvalidInputError('lista de rutas inválida')
  return x.map(asAbsolutePath)
}

export function asSpawnRequest(x: unknown): SpawnRequest {
  if (typeof x !== 'object' || x === null) throw new InvalidInputError('pedido inválido')
  const r = x as Record<string, unknown>
  const req: SpawnRequest = { cols: asDimension(r.cols), rows: asDimension(r.rows) }
  if (r.cwd !== undefined) req.cwd = asAbsolutePath(r.cwd)
  return req
}

const MAX_EXPLAIN_COMMAND = 4000
const MAX_EXPLAIN_OUTPUT = 20_000

export function asExplainRequest(x: unknown): ExplainRequest {
  const r = x as Partial<Record<keyof ExplainRequest, unknown>> | null
  if (!r || typeof r !== 'object') throw new InvalidInputError('petición inválida')
  if (typeof r.commandLine !== 'string' || r.commandLine.length > MAX_EXPLAIN_COMMAND) {
    throw new InvalidInputError('comando inválido')
  }
  if (typeof r.exitCode !== 'number' || !Number.isInteger(r.exitCode)) throw new InvalidInputError('código inválido')
  if (typeof r.output !== 'string' || r.output.length > MAX_EXPLAIN_OUTPUT) throw new InvalidInputError('salida inválida')
  const cwd = r.cwd === null ? null : asAbsolutePath(r.cwd)
  return { commandLine: r.commandLine, exitCode: r.exitCode, cwd, output: r.output }
}

export function asRequestId(x: unknown): string {
  if (typeof x !== 'string' || x.length === 0 || x.length > 100) throw new InvalidInputError('id inválido')
  return x
}

export function asPid(x: unknown): number {
  if (typeof x !== 'number' || !Number.isInteger(x) || x < 2 || x > 4_194_304) throw new InvalidInputError('pid inválido')
  return x
}

export function asPort(x: unknown): number {
  if (typeof x !== 'number' || !Number.isInteger(x) || x < 1 || x > 65535) throw new InvalidInputError('puerto inválido')
  return x
}

// Nombres de contenedor de Docker: así no llega nada raro a `docker stop`.
export function asContainerName(x: unknown): string {
  if (!isContainerName(x)) throw new InvalidInputError('contenedor inválido')
  return x
}

const SERVICE_ACTIONS: readonly string[] = ['start', 'stop', 'detail']

export function asServiceAction(x: unknown): ServiceAction {
  if (typeof x !== 'string' || !SERVICE_ACTIONS.includes(x)) throw new InvalidInputError('acción inválida')
  return x as ServiceAction
}

const MAX_QUERY = 1000

// Pedido de búsqueda global. El texto puede empezar con un guion: rg lo recibe
// después de `-e`, así que no se interpreta como opción.
export function asSearchRequest(x: unknown): SearchRequest {
  if (typeof x !== 'object' || x === null) throw new InvalidInputError('búsqueda inválida')
  const r = x as Record<string, unknown>
  const query = r.query
  if (typeof query !== 'string' || query.length === 0 || query.length > MAX_QUERY || /[\u0000\r\n]/.test(query)) {
    throw new InvalidInputError('texto de búsqueda inválido')
  }
  if (typeof r.caseSensitive !== 'boolean' || typeof r.regex !== 'boolean') throw new InvalidInputError('opciones de búsqueda inválidas')
  return { root: asRootPath(r.root), query, caseSensitive: r.caseSensitive, regex: r.regex }
}

const MUSIC_APPS: readonly MusicApp[] = ['spotify', 'youtube-music']
const MUSIC_COMMANDS: readonly MusicCommand[] = ['toggle', 'next', 'previous']
const MAX_TRACK_KEY = 2000
const MAX_SEEK_MS = 24 * 60 * 60 * 1000

function asMusicApp(x: unknown): MusicApp {
  if (typeof x !== 'string' || !(MUSIC_APPS as readonly string[]).includes(x)) throw new InvalidInputError('app inválida')
  return x as MusicApp
}

export function asMusicCommandRequest(x: unknown): MusicCommandRequest {
  if (typeof x !== 'object' || x === null) throw new InvalidInputError('pedido inválido')
  const r = x as Record<string, unknown>
  if (typeof r.command !== 'string' || !(MUSIC_COMMANDS as readonly string[]).includes(r.command)) {
    throw new InvalidInputError('comando inválido')
  }
  return { app: asMusicApp(r.app), command: r.command as MusicCommand }
}

export function asMusicSeekRequest(x: unknown): MusicSeekRequest {
  if (typeof x !== 'object' || x === null) throw new InvalidInputError('pedido inválido')
  const r = x as Record<string, unknown>
  if (typeof r.trackKey !== 'string' || r.trackKey.length > MAX_TRACK_KEY) throw new InvalidInputError('canción inválida')
  const ms = r.positionMs
  if (typeof ms !== 'number' || !Number.isInteger(ms) || ms < 0 || ms > MAX_SEEK_MS) throw new InvalidInputError('posición inválida')
  return { app: asMusicApp(r.app), trackKey: r.trackKey, positionMs: ms }
}

// Un cambio de ajustes: solo claves conocidas, cada una con un valor válido, y
// al menos una. Nunca llega una ruta, un comando ni un texto libre.
export function asSettingsPatch(x: unknown): SettingsPatch {
  if (typeof x !== 'object' || x === null || Array.isArray(x)) throw new InvalidInputError('ajustes inválidos')
  const r = x as Record<string, unknown>
  const keys = Object.keys(r)
  if (keys.length === 0) throw new InvalidInputError('ajustes vacíos')
  const out: SettingsPatch = {}
  for (const key of keys) {
    if (key === 'openAtLogin') {
      if (typeof r.openAtLogin !== 'boolean') throw new InvalidInputError('valor inválido')
      out.openAtLogin = r.openAtLogin
      continue
    }
    if (!(SETTING_KEYS as string[]).includes(key)) throw new InvalidInputError('ajuste desconocido')
    const k = key as keyof Settings
    if (!isValidSetting(k, r[key])) throw new InvalidInputError('valor inválido')
    ;(out as Record<string, unknown>)[key] = r[key]
  }
  return out
}

function reportedTab(x: unknown): ReportedTab {
  if (typeof x !== 'object' || x === null) throw new InvalidInputError('pestaña inválida')
  const o = x as Record<string, unknown>
  if (typeof o.active !== 'boolean') throw new InvalidInputError('pestaña inválida')
  if (o.kind === 'console') {
    if (o.cwd !== null && !isAbsolutePathText(o.cwd)) throw new InvalidInputError('carpeta inválida')
    if (o.name !== null && (typeof o.name !== 'string' || Array.from(o.name).length > MAX_TAB_NAME)) {
      throw new InvalidInputError('nombre inválido')
    }
    if (typeof o.pinned !== 'boolean' || typeof o.running !== 'boolean') throw new InvalidInputError('pestaña inválida')
    if (o.resumeHint !== null && !isClaudeResume(o.resumeHint)) throw new InvalidInputError('sesión inválida')
    return {
      kind: 'console',
      id: asConsoleId(o.id),
      cwd: o.cwd,
      name: o.name,
      pinned: o.pinned,
      running: o.running,
      resumeHint: o.resumeHint === null ? null : { sessionId: o.resumeHint.sessionId, cwd: o.resumeHint.cwd },
      active: o.active
    }
  }
  if (o.kind === 'editor') {
    if (!isAbsolutePathText(o.root) || !isRelPathText(o.rel)) throw new InvalidInputError('archivo inválido')
    return { kind: 'editor', root: o.root, rel: o.rel, active: o.active }
  }
  if (o.kind === 'settings') return { kind: 'settings', active: o.active }
  throw new InvalidInputError('pestaña inválida')
}

// La disposición de las pestañas que informa la interfaz (ver shared/layout.ts).
// Viene de la interfaz, no de un archivo: ante cualquier cosa inválida se rechaza entera.
export function asLayoutReport(x: unknown): LayoutReport {
  if (typeof x !== 'object' || x === null || Array.isArray(x)) throw new InvalidInputError('disposición inválida')
  const o = x as Record<string, unknown>
  if (!Array.isArray(o.tabs) || o.tabs.length > MAX_REPORTED_TABS) throw new InvalidInputError('disposición inválida')
  if (!isColorMap(o.colors)) throw new InvalidInputError('colores inválidos')
  const colors = validColors(o.colors)
  if (Object.keys(colors).length !== Object.keys(o.colors).length) throw new InvalidInputError('colores inválidos')
  return { tabs: o.tabs.map(reportedTab), colors }
}
