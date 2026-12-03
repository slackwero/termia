import { clipboard, ipcMain, shell, type WebContents } from 'electron'
import type { ClaudeNoticeRequest } from '../shared/api'
import type { RoutesSnapshot } from '../shared/types'
import type { ClaudeLimitsWatcher } from './limits/ClaudeLimitsWatcher'
import type { MusicService } from './music/MusicService'
import type { SettingsStore } from './settings/SettingsStore'
import { asLayoutReport, asMusicCommandRequest, asMusicSeekRequest, asSettingsPatch } from './validate'
import type { LayoutStore } from './restore/LayoutStore'
import type { ClaudeExplainer } from './claude/ClaudeExplainer'
import type { ClaudeSessions } from './claude/sessions'
import type { GitStatusReader } from './git/GitStatusReader'
import type { GitlabService } from './gitlab/GitlabService'
import type { PortsService } from './ports/PortsService'
import type { SystemService } from './system/SystemService'
import type { ProjectResolver } from './projects/ProjectResolver'
import type { PtyManager } from './pty/PtyManager'
import type { RoutesStore } from './store/RoutesStore'
import {
  asClaudeNotice,
  asClipboardText,
  InvalidInputError,
  asAbsolutePath,
  asOptionalAbsolutePath,
  asPid,
  asPort,
  asContainerName,
  asServiceAction,
  asFreshOptions,
  asGitlabId,
  asOverviewOptions,
  asProjectPath,
  asConsoleId,
  asDimension,
  asExplainRequest,
  asRequestId,
  asExternalUrl,
  asColorChoice,
  asFavoritePatch,
  asPathList,
  asNonNegativeInt,
  asPtyBytes,
  asPtyInput,
  asSpawnRequest
} from './validate'

export type SenderCheck = (sender: WebContents) => boolean

// Registra un canal de una vía. Los mensajes de otro remitente se ignoran y los
// inválidos se descartan sin tumbar el proceso principal.
export function onChannel(isTrusted: SenderCheck, channel: string, fn: (...args: unknown[]) => void): void {
  ipcMain.on(channel, (event, ...args: unknown[]) => {
    if (!isTrusted(event.sender)) return
    try {
      fn(...args)
    } catch (err) {
      if (!(err instanceof InvalidInputError)) console.error(`[ipc] ${channel}:`, err)
    }
  })
}

// Registra un canal con respuesta. Un error llega a la interfaz como promesa rechazada.
export function handleChannel(isTrusted: SenderCheck, channel: string, fn: (...args: unknown[]) => unknown): void {
  ipcMain.handle(channel, (event, ...args: unknown[]) => {
    if (!isTrusted(event.sender)) throw new Error('remitente no autorizado')
    return fn(...args)
  })
}

export function registerAppIpc(
  isTrusted: SenderCheck,
  deps: {
    closeWindow: () => void
    setBusyCount: (n: number) => void
    setDirtyCount: (n: number) => void
    notifyClaude: (n: ClaudeNoticeRequest) => void
    setAttentionCount: (n: number) => void
  }
): void {
  onChannel(isTrusted, 'app:openExternal', (url) => {
    void shell.openExternal(asExternalUrl(url))
  })
  onChannel(isTrusted, 'app:copyText', (text) => clipboard.writeText(asClipboardText(text)))
  onChannel(isTrusted, 'app:closeWindow', () => deps.closeWindow())
  onChannel(isTrusted, 'app:setBusyCount', (n) => deps.setBusyCount(asNonNegativeInt(n)))
  onChannel(isTrusted, 'app:setDirtyCount', (n) => deps.setDirtyCount(asNonNegativeInt(n)))
  onChannel(isTrusted, 'app:notifyClaude', (n) => deps.notifyClaude(asClaudeNotice(n)))
  onChannel(isTrusted, 'app:setAttentionCount', (n) => deps.setAttentionCount(asNonNegativeInt(n)))
}

export function registerRoutesIpc(
  store: RoutesStore,
  isTrusted: SenderCheck,
  notify: (snapshot: RoutesSnapshot) => void
): void {
  const changed = async (p: Promise<RoutesSnapshot>): Promise<RoutesSnapshot> => {
    const snapshot = await p
    notify(snapshot)
    return snapshot
  }
  handleChannel(isTrusted, 'routes:list', () => store.load())
  handleChannel(isTrusted, 'routes:addFavorite', (path) => changed(store.addFavorite(asAbsolutePath(path))))
  handleChannel(isTrusted, 'routes:updateFavorite', (path, patch) =>
    changed(store.updateFavorite(asAbsolutePath(path), asFavoritePatch(patch)))
  )
  handleChannel(isTrusted, 'routes:setColor', (path, color) => changed(store.setColor(asAbsolutePath(path), asColorChoice(color))))
  handleChannel(isTrusted, 'routes:removeFavorite', (path) => changed(store.removeFavorite(asAbsolutePath(path))))
  handleChannel(isTrusted, 'routes:touchRecent', (path) => changed(store.touchRecent(asAbsolutePath(path))))
  handleChannel(isTrusted, 'routes:exists', (paths) => store.exists(asPathList(paths)))
}

export function registerLimitsIpc(watcher: ClaudeLimitsWatcher, isTrusted: SenderCheck): void {
  handleChannel(isTrusted, 'limits:get', () => watcher.current())
}

// Los ajustes de la pestaña Configuración: solo claves y valores de la lista fija.
export function registerSettingsIpc(store: SettingsStore, isTrusted: SenderCheck): void {
  handleChannel(isTrusted, 'settings:get', () => store.snapshot())
  handleChannel(isTrusted, 'settings:update', (p) => store.update(asSettingsPatch(p)))
}

// Reabrir las consolas: el plan al abrir y la disposición que informa la interfaz.
export function registerLayoutIpc(store: LayoutStore, isTrusted: SenderCheck): void {
  handleChannel(isTrusted, 'layout:get', () => store.plan())
  onChannel(isTrusted, 'layout:report', (r) => store.report(asLayoutReport(r)))
}

// La música de la barra superior: cada pedido se valida y el servicio descarta
// los que ya no corresponden a lo que se muestra.
export function registerMusicIpc(music: MusicService, isTrusted: SenderCheck): void {
  handleChannel(isTrusted, 'music:get', () => music.snapshot())
  handleChannel(isTrusted, 'music:command', (r) => music.command(asMusicCommandRequest(r)))
  handleChannel(isTrusted, 'music:seek', (r) => music.seek(asMusicSeekRequest(r)))
  onChannel(isTrusted, 'music:openPermissions', () => music.openPermissions())
}

export function registerProjectsIpc(resolver: ProjectResolver, isTrusted: SenderCheck): void {
  handleChannel(isTrusted, 'projects:resolve', (cwd) => resolver.resolve(asAbsolutePath(cwd)))
}

export function registerGitIpc(reader: GitStatusReader, isTrusted: SenderCheck): void {
  handleChannel(isTrusted, 'git:status', (cwd, opts) => reader.read(asAbsolutePath(cwd), asFreshOptions(opts)))
}

export function registerGitlabIpc(gitlab: GitlabService, isTrusted: SenderCheck): void {
  handleChannel(isTrusted, 'gitlab:overview', (opts) => gitlab.overview(asOverviewOptions(opts)))
  handleChannel(isTrusted, 'gitlab:pipeline', (projectId, pipelineId) => gitlab.pipeline(asGitlabId(projectId), asGitlabId(pipelineId)))
  handleChannel(isTrusted, 'gitlab:findings', (projectId, pipelineId) => gitlab.findings(asGitlabId(projectId), asGitlabId(pipelineId)))
  handleChannel(isTrusted, 'gitlab:jobLog', (projectId, jobId) => gitlab.jobLog(asGitlabId(projectId), asGitlabId(jobId)))
  handleChannel(isTrusted, 'gitlab:explainJob', (projectId, jobId) => gitlab.explainJob(asGitlabId(projectId), asGitlabId(jobId)))
  handleChannel(isTrusted, 'gitlab:follow', (consoleId) => gitlab.follow(asConsoleId(consoleId)))
  handleChannel(isTrusted, 'gitlab:hide', (folder, project) => gitlab.hide(asAbsolutePath(folder), asProjectPath(project)))
  handleChannel(isTrusted, 'gitlab:connect', () => gitlab.connect())
  onChannel(isTrusted, 'gitlab:cancelConnect', () => gitlab.cancelConnect())
  handleChannel(isTrusted, 'gitlab:disconnect', () => gitlab.disconnect())
}

export function registerExplainIpc(explainer: ClaudeExplainer, isTrusted: SenderCheck): void {
  handleChannel(isTrusted, 'explain:start', (req) => explainer.start(asExplainRequest(req)))
  onChannel(isTrusted, 'explain:cancel', (id) => explainer.cancel(asRequestId(id)))
}

export function registerSessionsIpc(sessions: ClaudeSessions, isTrusted: SenderCheck): void {
  handleChannel(isTrusted, 'sessions:list', (root) => sessions.list(asOptionalAbsolutePath(root)))
}

export function registerSystemIpc(system: SystemService, isTrusted: SenderCheck): void {
  handleChannel(isTrusted, 'system:snapshot', (opts) => system.snapshot(asFreshOptions(opts)))
  handleChannel(isTrusted, 'system:setAwake', (on) => {
    if (typeof on !== 'boolean') throw new InvalidInputError('valor inválido')
    return system.setAwake(on)
  })
  handleChannel(isTrusted, 'system:terminate', (pid) => system.terminate(asPid(pid)))
  handleChannel(isTrusted, 'system:service', (index, action) => {
    const i = asNonNegativeInt(index)
    if (i >= 100) throw new InvalidInputError('servicio inválido')
    return system.service(i, asServiceAction(action))
  })
}

export function registerPortsIpc(ports: PortsService, isTrusted: SenderCheck): void {
  handleChannel(isTrusted, 'ports:list', () => ports.list())
  handleChannel(isTrusted, 'ports:kill', (pid, port) => ports.kill(asPid(pid), asPort(port)))
  handleChannel(isTrusted, 'ports:routerConfigured', () => ports.routerConfigured())
  handleChannel(isTrusted, 'ports:stopContainer', (name) => ports.stopContainer(asContainerName(name)))
  handleChannel(isTrusted, 'ports:routerLast', () => ports.routerLast())
  handleChannel(isTrusted, 'ports:routerList', () => ports.routerList())
  handleChannel(isTrusted, 'ports:routerOpen', (port) => ports.routerOpen(asPort(port)))
  handleChannel(isTrusted, 'ports:routerClose', (port) => ports.routerClose(asPort(port)))
}

export function registerPtyIpc(
  manager: PtyManager,
  isTrusted: SenderCheck,
  resolveCwd: (cwd: string | undefined) => Promise<string>,
  openFolder: (id: string) => Promise<void>
): void {
  handleChannel(isTrusted, 'pty:spawn', async (req) => {
    const r = asSpawnRequest(req)
    return manager.spawn({ ...r, cwd: await resolveCwd(r.cwd) })
  })
  handleChannel(isTrusted, 'pty:foreground', (id) => manager.foregroundProcess(asConsoleId(id)))
  onChannel(isTrusted, 'pty:openFolder', (id) => {
    openFolder(asConsoleId(id)).catch((err) => console.error('[consolas] abrir en el Finder:', err))
  })
  onChannel(isTrusted, 'pty:write', (id, data) => manager.write(asConsoleId(id), asPtyInput(data)))
  onChannel(isTrusted, 'pty:writeBinary', (id, bytes) => manager.write(asConsoleId(id), asPtyBytes(bytes)))
  onChannel(isTrusted, 'pty:resize', (id, cols, rows) =>
    manager.resize(asConsoleId(id), asDimension(cols), asDimension(rows))
  )
  onChannel(isTrusted, 'pty:kill', (id) => manager.kill(asConsoleId(id)))
  onChannel(isTrusted, 'pty:ack', (id, chars) => manager.ack(asConsoleId(id), asNonNegativeInt(chars)))
}
