import type { ExplainEvent, ExplainRequest } from './explain'
import type { SearchRequest, SearchResult } from './search'
import type { DirListing, FileRead, FileWrite, FilesChange, WatchSet } from './files'
import type { GitlabConnectResult, GitlabOverview, PipelineDetail, PipelineFindings, PipelineReveal } from './gitlab'
import type { GitInfo } from './git'
import type { LimitsSnapshot } from './limits'
import type { MusicCommandRequest, MusicSeekRequest, MusicSnapshot } from './music'
import type { SettingsPatch, SettingsSnapshot } from './settings'
import type { LayoutReport, RestorePlan } from './layout'
import type { ListeningPort, RouterResult } from './ports'
import type { ClaudeSession } from './sessions'
import type { PaletteColor } from './palette'
import type { ServiceAction, SystemSnapshot } from './system'
import type {
  ConsoleId,
  FavoritePatch,
  MenuAction,
  RoutesSnapshot,
  PtyDataEvent,
  ProjectInfo,
  PtyExitEvent,
  RendererKind,
  SpawnRequest,
  SpawnResult
} from './types'

// La API que el preload expone como window.termia. Es la única forma en que la
// interfaz habla con el proceso principal.

export type Unsubscribe = () => void

export interface TermiaPtyApi {
  spawn(r: SpawnRequest): Promise<SpawnResult>
  write(id: ConsoleId, data: string): void
  writeBinary(id: ConsoleId, bytes: Uint8Array): void
  resize(id: ConsoleId, cols: number, rows: number): void
  kill(id: ConsoleId): void
  ack(id: ConsoleId, chars: number): void
  foregroundProcess(id: ConsoleId): Promise<string | null>
  // Abre en el Finder la carpeta en la que está la shell de esa consola.
  openFolder(id: ConsoleId): void
  onData(cb: (e: PtyDataEvent) => void): Unsubscribe
  onExit(cb: (e: PtyExitEvent) => void): Unsubscribe
}

export interface TermiaRoutesApi {
  list(): Promise<RoutesSnapshot>
  addFavorite(path: string): Promise<RoutesSnapshot>
  updateFavorite(path: string, patch: FavoritePatch): Promise<RoutesSnapshot>
  removeFavorite(path: string): Promise<RoutesSnapshot>
  // El color elegido para un proyecto, favorita o no; null lo quita.
  setColor(path: string, color: PaletteColor | null): Promise<RoutesSnapshot>
  touchRecent(path: string): Promise<RoutesSnapshot>
  exists(paths: string[]): Promise<Record<string, boolean>>
  onChange(cb: (s: RoutesSnapshot) => void): Unsubscribe
}

export interface TermiaLimitsApi {
  get(): Promise<LimitsSnapshot>
  onChange(cb: (s: LimitsSnapshot) => void): Unsubscribe
}

export interface TermiaSettingsApi {
  get(): Promise<SettingsSnapshot>
  update(p: SettingsPatch): Promise<SettingsSnapshot>
  onChange(cb: (s: SettingsSnapshot) => void): Unsubscribe
}

// Reabrir las consolas: el plan al abrir y la disposición de las pestañas.
export interface TermiaLayoutApi {
  // El plan para restaurar al abrir; null si no hay nada que reabrir o «Reabrir» está apagado.
  get(): Promise<RestorePlan | null>
  // La disposición actual de las pestañas (una vía).
  report(r: LayoutReport): void
}

export interface TermiaMusicApi {
  get(): Promise<MusicSnapshot>
  command(r: MusicCommandRequest): Promise<void>
  seek(r: MusicSeekRequest): Promise<void>
  // Abre Ajustes del Sistema en Automatización (el permiso de Spotify).
  openPermissions(): void
  onChange(cb: (s: MusicSnapshot) => void): Unsubscribe
}

export interface TermiaProjectsApi {
  resolve(cwd: string): Promise<ProjectInfo>
}

// Un aviso de Claude Code para mostrar como notificación de macOS.
export interface ClaudeNoticeRequest {
  consoleId: string
  alert: 'blocked' | 'done' | 'error'
  title: string
  body: string
}

export interface TermiaAppApi {
  closeWindow(): void
  // Cuántas consolas tienen un comando en curso: ⌘Q pide confirmación si hay alguna.
  setBusyCount(n: number): void
  // Cuántos editores tienen cambios sin guardar: cerrar o salir también lo avisa.
  setDirtyCount(n: number): void
  // Notificación de macOS para un aviso de Claude Code.
  notifyClaude(n: ClaudeNoticeRequest): void
  // El número del Dock: consolas que esperan al usuario.
  setAttentionCount(n: number): void
  // Copia texto al portapapeles del sistema (máximo 100 000 caracteres).
  copyText(text: string): void
}

export interface TermiaApi {
  pty: TermiaPtyApi
  git: { status(cwd: string, opts?: { fresh?: boolean }): Promise<GitInfo | null> }
  gitlab: {
    // `expand`: carpetas cuyos repos se cargan todos («y N repos más»).
    // `regroup`: vuelve a mirar las consolas sin pedirle a GitLab datos frescos.
    overview(opts?: { fresh?: boolean; expand?: string[]; regroup?: boolean }): Promise<GitlabOverview>
    connect(): Promise<GitlabConnectResult>
    cancelConnect(): void
    disconnect(): Promise<GitlabOverview>
    pipeline(projectId: number, pipelineId: number): Promise<PipelineDetail>
    // Los hallazgos de seguridad de un pipeline terminado; null si GitLab no los da.
    findings(projectId: number, pipelineId: number): Promise<PipelineFindings | null>
    // El final del log de un job, sin secretos ni colores.
    jobLog(projectId: number, jobId: number): Promise<string>
    // Pide a Claude que explique un job que falló; el resultado llega por explain.onEvent.
    explainJob(projectId: number, jobId: number): Promise<string>
    // Abre el selector de carpetas y sigue ese clon en la carpeta de la consola.
    follow(consoleId: string): Promise<{ ok: boolean; message?: string }>
    hide(folder: string, projectPath: string): Promise<void>
    // El clic en un aviso de pipeline.
    onRevealPipeline(cb: (p: PipelineReveal) => void): Unsubscribe
  }
  files: {
    list(root: string, rel: string): Promise<DirListing>
    read(root: string, rel: string): Promise<FileRead>
    write(root: string, rel: string, text: string, expectedHash: string | null): Promise<FileWrite>
    // Dice qué carpetas y archivos están a la vista; reemplaza el conjunto anterior.
    watch(set: WatchSet): void
    // Muestra el archivo en el Finder.
    reveal(root: string, rel: string): void
    onChange(cb: (e: FilesChange) => void): Unsubscribe
  }
  search: {
    // Busca en la raíz; el resultado dice por qué no se pudo, si no se pudo.
    start(id: string, req: SearchRequest): Promise<SearchResult>
    cancel(id: string): void
  }
  explain: {
    start(r: ExplainRequest): Promise<string>
    cancel(requestId: string): void
    onEvent(cb: (e: ExplainEvent) => void): Unsubscribe
  }
  sessions: { list(root: string | null): Promise<ClaudeSession[]> }
  system: {
    snapshot(opts?: { fresh?: boolean }): Promise<SystemSnapshot>
    setAwake(on: boolean): Promise<SystemSnapshot>
    terminate(pid: number): Promise<SystemSnapshot>
    service(index: number, action: ServiceAction): Promise<SystemSnapshot>
    onChange(cb: (s: SystemSnapshot) => void): Unsubscribe
  }
  ports: {
    list(): Promise<ListeningPort[]>
    kill(pid: number, port: number): Promise<void>
    stopContainer(name: string): Promise<void>
    routerLast(): Promise<RouterResult | null>
    routerConfigured(): Promise<{ configured: boolean; error: string | null }>
    routerList(): Promise<RouterResult>
    routerOpen(port: number): Promise<RouterResult>
    routerClose(port: number): Promise<RouterResult>
  }
  projects: TermiaProjectsApi
  routes: TermiaRoutesApi
  limits: TermiaLimitsApi
  music: TermiaMusicApi
  settings: TermiaSettingsApi
  layout: TermiaLayoutApi
  app: TermiaAppApi
  config: { renderer: RendererKind; home: string }
  onMenu(cb: (a: MenuAction) => void): Unsubscribe
  // Un clic en una notificación pide activar esa consola.
  onActivateConsole(cb: (id: string) => void): Unsubscribe
  openExternal(url: string): void
}
