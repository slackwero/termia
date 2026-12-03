import { app, dialog, ipcMain, Menu, Notification, shell, type BrowserWindow, type WebContents } from 'electron'
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, rmSync, watch as fsWatch, writeFileSync } from 'node:fs'
import { stat } from 'node:fs/promises'
import { homedir, networkInterfaces, userInfo } from 'node:os'
import { join, sep } from 'node:path'
import * as pty from 'node-pty'
import { limitsFile, testHooksAllowed, userDataDir } from './paths'
import { handleChannel, onChannel, registerLayoutIpc, registerSettingsIpc, registerMusicIpc, registerAppIpc, registerExplainIpc, registerGitlabIpc, registerGitIpc, registerLimitsIpc, registerProjectsIpc, registerPtyIpc, registerRoutesIpc, registerPortsIpc, registerSessionsIpc, registerSystemIpc } from './ipc'
import { testOverrides } from './testOverrides'
import { killAllRunning, runCommand } from './exec/run'
import { FileService, gitIgnoredNames, watchedFileHash } from './files/FileService'
import { FileWatcher } from './files/FileWatcher'
import { registerFilesIpc } from './files/ipc'
import { RootRegistry, lsofCwds } from './files/RootRegistry'
import { createToolEnv } from './exec/toolEnv'
import { SearchService } from './search/SearchService'
import { asRequestId, asSearchRequest } from './validate'
import { ClaudeExplainer } from './claude/ClaudeExplainer'
import { CaffeinateManager, spawnCaffeinate } from './system/CaffeinateManager'
import { ServicesManager } from './system/ServicesManager'
import { PortsService } from './ports/PortsService'
import { SystemService } from './system/SystemService'
import { loadLocalConfig } from './config/localConfig'
import { ClaudeSessions } from './claude/sessions'
import { ConsoleLinks } from './gitlab/ConsoleLinks'
import { FollowStore } from './gitlab/FollowStore'
import { GitlabService } from './gitlab/GitlabService'
import { LocalRepos } from './gitlab/localRepos'
import { PipelineWatch } from './gitlab/PipelineWatch'
import { RepoActivity } from './gitlab/RepoActivity'
import { subagentTranscripts, TranscriptTail } from './gitlab/transcriptRefs'
import { GitStatusReader } from './git/GitStatusReader'
import { ClaudeLimitsWatcher } from './limits/ClaudeLimitsWatcher'
import { mediaRemotePaths } from './music/adapterPaths'
import { SettingsStore, type LoginItem } from './settings/SettingsStore'
import { applyMainSettings, type MainEffects } from './settings/applyMainSettings'
import type { Settings } from '../shared/settings'
import { MusicService } from './music/MusicService'
import { SpotifySource } from './music/SpotifySource'
import { YoutubeMusicSource, spawnLineStream } from './music/YoutubeMusicSource'
import { buildAppMenu } from './menu'
import { MenuQueue } from './menuQueue'
import { quitMessage } from './quitDialog'
import { AppTray, trayIconPath } from './tray/AppTray'
import { ClaudeNotifier } from './notify/ClaudeNotifier'
import { DockBadge } from './notify/DockBadge'
import { retainNotification, revealWindow, type NotificationLike } from './notify/native'
import { ProjectResolver, defaultRunGit } from './projects/ProjectResolver'
import { RoutesStore } from './store/RoutesStore'
import { PtyManager } from './pty/PtyManager'
import { checkWithin, isDirectory, resolveCwd } from './pty/cwd'
import { buildShellEnv, childBaseEnv, integrationDir } from './pty/shellEnv'
import { isBundle, openConsoleFolder } from './pty/openFolder'
import { createRendererGoneHandler } from './rendererCrash'
import { LayoutStore } from './restore/LayoutStore'
import { lookupSessions, lookupSessionsSync, type SessionFinderDeps } from './restore/sessionFinder'
import { createMainWindow } from './window'

function readPackageJson(): Record<string, unknown> {
  try {
    return JSON.parse(readFileSync(join(app.getAppPath(), 'package.json'), 'utf8')) as Record<string, unknown>
  } catch {
    return {}
  }
}

// Las variables de prueba solo valen en desarrollo o en la variante de prueba:
// la app instalada las ignora.
const testHooks = testHooksAllowed({ isPackaged: app.isPackaged, packageJson: readPackageJson() })
// Una carpeta de datos temporal, para las pruebas.
const userDataOverride = testHooks ? process.env.TERMIA_USER_DATA_DIR : undefined
app.setPath(
  'userData',
  userDataDir({ isPackaged: app.isPackaged, appData: app.getPath('appData'), override: userDataOverride })
)

let mainWindow: BrowserWindow | null = null
// La foto de las pestañas para reabrirlas (consolas.json). Se crea al arrancar,
// después de leer los ajustes.
let layoutStore: LayoutStore | null = null

// Los conteos que informa la interfaz son de esa interfaz: una que se cae o se
// recarga se lleva sus comandos y sus editores, y la nueva informa los suyos
// solo cuando cambian.
function resetRendererCounts(): void {
  busyCount = 0
  dirtyCount = 0
}

// Si la interfaz se cae, sus consolas quedarían huérfanas: se cierran, se borran
// el conteo de ocupadas y el número del Dock, y la ventana se recarga (ver
// rendererCrash.ts).
function watchRendererCrash(win: BrowserWindow): void {
  const onGone = createRendererGoneHandler({
    saveLayout: () => layoutStore?.snapshotNow(),
    disposeConsoles: () => ptyManager.disposeAll(),
    resetBusy: resetRendererCounts,
    resetBadge: () => dockBadge.set(0),
    reload: () => {
      if (!win.isDestroyed()) win.webContents.reload()
    },
    now: () => Date.now()
  })
  win.webContents.on('render-process-gone', (_event, details) => onGone(details.reason))
}
// El número del Dock (ver notify/DockBadge.ts).
const dockBadge = new DockBadge((n) => app.setBadgeCount(n))
// Consolas con un comando en curso, según la interfaz.
let busyCount = 0
// Editores con cambios sin guardar, según la interfaz.
let dirtyCount = 0
// La interfaz pidió cerrar porque se quedó sin pestañas (ni consolas ni editores).
let closingWithoutTabs = false

// IPv4 de esta Mac (sin loopback): las reglas del router que apuntan aquí.
function localIPv4(): string[] {
  return Object.values(networkInterfaces())
    .flatMap((list) => list ?? [])
    .filter((a) => a.family === 'IPv4' && !a.internal)
    .map((a) => a.address)
}

function userShell(): string {
  try {
    const shell = userInfo().shell
    if (shell && shell.startsWith('/')) return shell
  } catch {
    // Sin información del usuario: se usa zsh.
  }
  return '/bin/zsh'
}

// El archivo de marca que apaga las sugerencias en línea de las consolas (ver
// resources/shell/zsh/termia-sugerencias.zsh): existe solo con el ajuste apagado.
const suggestionsOffFile = (): string => join(app.getPath('userData'), 'sugerencias-apagadas')

// Un único entorno para todos los programas externos (PATH de la shell de login).
const toolEnv = createToolEnv({ shell: userShell(), baseEnv: process.env, home: homedir() })

const ptyManager = new PtyManager({
  spawn: (file, args, opts) => pty.spawn(file, args, opts),
  send: (channel, payload) => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(channel, payload)
  },
  envFor: (_cwd, nonce) =>
    buildShellEnv({
      baseEnv: childBaseEnv(process.env),
      shell: userShell(),
      integrationDir: integrationDir({
        isPackaged: app.isPackaged,
        appPath: app.getAppPath(),
        resourcesPath: process.resourcesPath
      }),
      systemLocale: app.getSystemLocale(),
      home: homedir(),
      nonce,
      suggestionsOffFile: suggestionsOffFile()
    }),
  // La carpeta ya llega resuelta por el IPC (resolveCwd, asíncrona).
  resolveCwd: (cwd) => cwd ?? homedir()
})

// Ninguna página puede abrir ventanas, navegar ni incrustar otras páginas.
app.on('web-contents-created', (_event, contents) => {
  contents.on('will-attach-webview', (event) => event.preventDefault())
  contents.on('will-navigate', (event) => event.preventDefault())
  contents.setWindowOpenHandler(() => ({ action: 'deny' }))
})

// Ruta del ripgrep incluido. En la app empaquetada el binario está fuera del
// asar (asarUnpack), y un programa externo no puede ejecutarse desde dentro.
function bundledRgPath(): string | null {
  try {
    const { rgPath } = require('@vscode/ripgrep') as { rgPath: string }
    return rgPath.replace(`app.asar${sep}`, `app.asar.unpacked${sep}`)
  } catch (err) {
    console.error('[search] no se encontró ripgrep:', err)
    return null
  }
}

app.on('window-all-closed', () => app.quit())
// will-quit llega cuando la salida ya es definitiva: después de que la ventana
// aceptó cerrarse. En before-quit sería demasiado pronto, porque el diálogo
// "Hay comandos en curso" todavía puede cancelarla.
app.on('will-quit', () => {
  ptyManager.disposeAll()
  // Los programas externos en curso (git, servicios) no deben sobrevivir a la app.
  killAllRunning()
})

void app.whenReady().then(async () => {
  const isTrusted = (sender: WebContents): boolean =>
    !!mainWindow && !mainWindow.isDestroyed() && sender.id === mainWindow.webContents.id
  // Los ajustes de la pestaña Configuración, leídos antes de crear la ventana, la
  // música, los avisos y el ícono. En pruebas y desarrollo, el inicio de sesión
  // es uno falso en memoria: nunca se toca el de macOS.
  let fakeLogin = false
  const loginItem: LoginItem = testHooks
    ? { get: () => fakeLogin, set: (on) => (fakeLogin = on) }
    : { get: () => app.getLoginItemSettings().openAtLogin, set: (on) => app.setLoginItemSettings({ openAtLogin: on }) }
  const settingsStore = new SettingsStore({
    file: join(app.getPath('userData'), 'ajustes.json'),
    loginItem,
    onChange: (s) => {
      // Lo del proceso principal (ícono, Dock, música) se aplica aquí; lo demás, en la interfaz.
      if (mainEffects) applyMainSettings(s.settings, appliedSettings, mainEffects)
      appliedSettings = s.settings
      layoutStore?.settingsChanged()
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('settings:changed', s)
    }
  })
  // Se completan cuando existen el ícono, el Dock y la música (más abajo).
  let mainEffects: MainEffects | null = null
  let appliedSettings: Settings | null = null
  await settingsStore.load()
  registerSettingsIpc(settingsStore, isTrusted)
  // Reabrir las consolas: la sesión de Claude de cada consola sale de
  // ~/.claude/sessions (ver restore/sessionFinder.ts).
  const sessionFinder: SessionFinderDeps = {
    sessionsDir: join(homedir(), '.claude', 'sessions'),
    projectsDir: join(homedir(), '.claude', 'projects'),
    ps: async () => {
      const r = await runCommand('/bin/ps', ['-A', '-o', 'pid=,ppid='], { timeoutMs: 2000 })
      return r.code === 0 ? r.stdout : null
    },
    psSync: () => {
      try {
        return execFileSync('/bin/ps', ['-A', '-o', 'pid=,ppid='], { encoding: 'utf8', timeout: 1000, maxBuffer: 4 * 1024 * 1024 })
      } catch {
        return null
      }
    }
  }
  const layout = new LayoutStore({
    file: join(app.getPath('userData'), 'consolas.json'),
    home: homedir(),
    options: () => {
      const s = settingsStore.current()
      return { reopen: s.reopenConsoles, resume: s.resumeClaude }
    },
    shellPids: () => ptyManager.shellPids(),
    lookup: (shells) => lookupSessions(shells, sessionFinder),
    lookupSync: (shells) => lookupSessionsSync(shells, sessionFinder),
    // Con tiempo límite: un disco de red colgado no puede dejar el arranque sin consolas.
    isDir: (p) => checkWithin(isDirectory, p),
    isFile: (p) => checkWithin(async (f) => (await stat(f)).isFile(), p),
    setTimer: (fn, ms) => {
      const t = setTimeout(fn, ms)
      return () => clearTimeout(t)
    }
  })
  await layout.load()
  layoutStore = layout
  registerLayoutIpc(layout, isTrusted)
  app.on('will-quit', () => layout.dispose())
  registerPtyIpc(
    ptyManager,
    isTrusted,
    (cwd) => resolveCwd({ cwd, home: homedir(), isDirectory }),
    (id) =>
      openConsoleFolder(
        {
          shellPid: (consoleId) => ptyManager.shellPids().get(consoleId),
          shellCwd: async (pid) => (await lsofCwds(runCommand, [pid])).get(pid) ?? null,
          isBundle,
          open: (dir) => shell.openPath(dir),
          reveal: (dir) => shell.showItemInFolder(dir)
        },
        id
      )
  )
  registerGitIpc(new GitStatusReader({ run: runCommand, env: () => toolEnv.env() }), isTrusted)
  // Carpeta de trabajo vacía para `claude -p`: así no se cargan ajustes ni hooks de otro proyecto.
  const explainDir = join(app.getPath('userData'), 'explicar')
  mkdirSync(explainDir, { recursive: true })
  const explainer = new ClaudeExplainer({
    run: runCommand,
    tools: toolEnv,
    claudeBin: testOverrides(process.env, testHooks).claudeBin,
    workDir: explainDir,
    emit: (e) => {
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('explain:event', e)
    }
  })
  app.on('will-quit', () => explainer.disposeAll())
  registerExplainIpc(explainer, isTrusted)
  // Los avisos vivos (de Claude y de pipelines): macOS los suelta si nadie los retiene.
  const aliveNotifications = new Set<NotificationLike>()
  // GitLab: lo que se mueve en los repos de las consolas abiertas. El navegador
  // se abre para autorizar y, al volver, TermIA pasa al frente.
  const gitlabRepos = new LocalRepos({ run: runCommand, env: () => toolEnv.env() })
  const gitlabFollows = new FollowStore({ file: join(app.getPath('userData'), 'gitlab-seguimiento.json') })
  await gitlabFollows.load()
  const gitlabWatch = new PipelineWatch({
    notify: (n) => {
      // Los ajustes «Avisar cuando termina un pipeline», «Notificación de macOS» y «Sonido».
      const prefs = settingsStore.current()
      if (!prefs.notifications || !prefs.pipelineNotices) return
      const notification = new Notification({ title: n.title, body: n.body, silent: !prefs.notificationSound })
      notification.on('click', () => {
        if (!mainWindow || mainWindow.isDestroyed()) return
        revealWindow(mainWindow)
        mainWindow.webContents.send('gitlab:revealPipeline', { projectId: n.projectId, pipelineId: n.pipelineId })
      })
      retainNotification(aliveNotifications, notification)
      notification.show()
    }
  })
  const gitlab = new GitlabService({
    run: runCommand,
    tools: toolEnv,
    loadConfig: () => loadLocalConfig(app.getPath('userData')),
    overrides: testOverrides(process.env, testHooks),
    openExternal: (url) => void shell.openExternal(url),
    focusApp: () => {
      if (mainWindow && !mainWindow.isDestroyed()) revealWindow(mainWindow)
    },
    links: new ConsoleLinks({
      consoles: async () => {
        const shells = ptyManager.shellPids()
        const cwds = await lsofCwds(runCommand, [...shells.values()])
        const out = new Map<string, string>()
        for (const [id, pid] of shells) {
          const cwd = cwds.get(pid)
          if (cwd) out.set(id, cwd)
        }
        return out
      },
      sessions: () => lookupSessions(ptyManager.shellPids(), sessionFinder),
      repos: gitlabRepos,
      tail: new TranscriptTail(),
      subagents: subagentTranscripts,
      follows: gitlabFollows,
      projectsDir: sessionFinder.projectsDir,
      home: homedir()
    }),
    activity: new RepoActivity(),
    watch: gitlabWatch,
    follows: gitlabFollows,
    repos: gitlabRepos,
    explain: (r) => explainer.startJob(r),
    pickFolder: async () => {
      if (!mainWindow || mainWindow.isDestroyed()) return null
      const r = await dialog.showOpenDialog(mainWindow, { title: 'Seguir repo de GitLab', buttonLabel: 'Seguir', properties: ['openDirectory'] })
      return r.canceled ? null : (r.filePaths[0] ?? null)
    }
  })
  registerGitlabIpc(gitlab, isTrusted)
  gitlab.startWatchLoop()
  app.on('will-quit', () => gitlab.stopWatchLoop())
  registerSessionsIpc(new ClaudeSessions({ projectsDir: join(homedir(), '.claude', 'projects') }), isTrusted)
  // El ícono de la barra de menú se crea más abajo, cuando ya hay límites y ventana.
  let tray: AppTray | null = null
  // Sistema: el caffeinate propio, quién mantiene despierta la Mac y los servicios
  // de config.json. Al salir se matan el caffeinate y las acciones en curso.
  const caffeinate = new CaffeinateManager({ spawnCaffeinate, run: runCommand, env: () => toolEnv.env(), selfPid: process.pid, onChange: () => void system.notify() })
  const system: SystemService = new SystemService({
    caffeinate,
    services: new ServicesManager({
      run: runCommand,
      tools: toolEnv,
      loadConfig: () => loadLocalConfig(app.getPath('userData')),
      onChange: () => void system.notify()
    }),
    dataDir: app.getPath('userData'),
    emit: (s) => {
      tray?.setSystem(s)
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('system:changed', s)
    }
  })
  system.start()
  app.on('will-quit', () => {
    system.stop()
    system.dispose()
  })
  registerSystemIpc(system, isTrusted)
  const ports = new PortsService({
    run: runCommand,
    tools: toolEnv,
    loadConfig: () => loadLocalConfig(app.getPath('userData')),
    shellPids: () => ptyManager.shellPids(),
    dockerBin: testOverrides(process.env, testHooks).dockerBin,
    localAddresses: () => testOverrides(process.env, testHooks).localAddresses ?? localIPv4(),
    now: () => Date.now()
  })
  app.on('will-quit', () => ports.dispose())
  registerPortsIpc(ports, isTrusted)
  const projectResolver = new ProjectResolver({ runGit: defaultRunGit, home: homedir() })
  registerProjectsIpc(projectResolver, isTrusted)
  // Archivos del panel de herramientas: solo carpetas de shells vivas (o fijadas
  // por un archivo abierto), nunca lo que diga la interfaz.
  const fileRoots = new RootRegistry({
    shellPids: () => ptyManager.shellPids(),
    shellCwds: (pids) => lsofCwds(runCommand, pids),
    projectRoot: async (cwd) => (await projectResolver.resolve(cwd)).root,
    home: homedir()
  })
  const fileWatcher = new FileWatcher({
    watch: fsWatch,
    readHash: watchedFileHash,
    emit: (e) => {
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('files:changed', e)
    }
  })
  app.on('will-quit', () => fileWatcher.dispose())
  registerFilesIpc(
    {
      files: new FileService({
        roots: fileRoots,
        gitIgnored: async (root, relDir, names) => gitIgnoredNames(runCommand, root, relDir, names, await toolEnv.env())
      }),
      roots: fileRoots,
      watcher: fileWatcher,
      reveal: (abs) => shell.showItemInFolder(abs)
    },
    isTrusted
  )
  // Búsqueda global: ripgrep viene con la app y solo corre en raíces permitidas.
  const search = new SearchService({ rgPath: bundledRgPath(), roots: fileRoots, home: homedir(), env: () => toolEnv.env() })
  app.on('will-quit', () => search.cancelAll())
  const searchSlowMs = testOverrides(process.env, testHooks).searchSlowMs ?? 0
  handleChannel(isTrusted, 'search:start', async (id, req) => {
    const request = asSearchRequest(req)
    const result = await search.search(asRequestId(id), request)
    // Solo en pruebas: una respuesta tardía de una búsqueda corta.
    if (searchSlowMs > 0 && request.query.length < 3) {
      await new Promise((r) => setTimeout(r, searchSlowMs))
      // Solo en pruebas: cuántas respuestas tardías ya salieron, para que una prueba espere una señal y no un plazo.
      const g = globalThis as { termiaSlowSearchesDone?: number }
      g.termiaSlowSearchesDone = (g.termiaSlowSearchesDone ?? 0) + 1
    }
    return result
  })
  onChannel(isTrusted, 'search:cancel', (id) => search.cancel(asRequestId(id)))
  registerRoutesIpc(
    new RoutesStore(app.getPath('userData')),
    isTrusted,
    (snapshot) => {
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('routes:changed', snapshot)
    }
  )
  // Avisos de Claude Code: notificación de macOS con el sonido por omisión. Un
  // clic trae la ventana y activa esa consola; sin clic, TermIA no se adelanta.
  app.on('did-become-active', () => dockBadge.reapply())
  const claudeNotifier = new ClaudeNotifier({
    now: () => Date.now(),
    show: (n, onClick) => {
      // Los ajustes «Notificación de macOS» y «Sonido». El aviso en la pestaña sigue siempre.
      const prefs = settingsStore.current()
      if (!prefs.notifications) return
      const notification = new Notification({ title: n.title, body: n.body, silent: !prefs.notificationSound })
      notification.on('click', onClick)
      retainNotification(aliveNotifications, notification)
      notification.show()
    },
    afterShow: () => dockBadge.reapply(),
    activate: (consoleId) => {
      if (!mainWindow || mainWindow.isDestroyed()) return
      revealWindow(mainWindow)
      mainWindow.webContents.send('app:activateConsole', consoleId)
    }
  })
  const limits = new ClaudeLimitsWatcher(
    limitsFile({ appData: app.getPath('appData'), override: userDataOverride }),
    (snapshot) => {
      tray?.setLimits(snapshot)
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('limits:changed', snapshot)
    }
  )
  limits.start()
  app.on('will-quit', () => limits.stop())
  // La música de la barra superior: Spotify por AppleScript y YouTube Music por
  // el "Ahora suena" de macOS. En pruebas y en desarrollo, cada fuente corre solo
  // con su programa falso (o con TERMIA_MUSIC_REAL=1): así una prueba nunca toca
  // el Spotify real ni le hace a macOS pedir permiso.
  const musicOverrides = testOverrides(process.env, testHooks)
  const realMusic = !testHooks || musicOverrides.musicReal === true
  const musicEnv = (): Record<string, string> => childBaseEnv(process.env) as Record<string, string>
  const setTimer = (fn: () => void, ms: number): (() => void) => {
    const t = setTimeout(fn, ms)
    return () => clearTimeout(t)
  }
  const adapter = mediaRemotePaths({ isPackaged: app.isPackaged, appPath: app.getAppPath(), resourcesPath: process.resourcesPath })
  const spotifyBin = musicOverrides.osascriptBin ?? (realMusic ? '/usr/bin/osascript' : null)
  const spotifySource = spotifyBin
    ? new SpotifySource({ run: runCommand, osascript: spotifyBin, env: musicEnv, now: Date.now, setTimer, onChange: () => music.refresh() })
    : null
  const youtubeAdapter = musicOverrides.mediaRemoteBin
    ? { file: musicOverrides.mediaRemoteBin, prefix: [] }
    : realMusic
      ? { file: '/usr/bin/perl', prefix: [adapter.script, adapter.framework] }
      : null
  const youtubeSource = youtubeAdapter
    ? new YoutubeMusicSource({
        adapter: youtubeAdapter,
        testClient: musicOverrides.mediaRemoteBin ? null : adapter.testClient,
        run: runCommand,
        spawnStream: (file, args) => spawnLineStream(file, args, musicEnv()),
        env: musicEnv,
        now: Date.now,
        setTimer,
        onChange: () => music.refresh()
      })
    : null
  const music: MusicService = new MusicService({
    spotify: spotifySource,
    youtube: youtubeSource,
    emit: (s) => {
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('music:changed', s)
    },
    openAutomationSettings: () => {
      void shell.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_Automation')
    }
  })
  app.on('will-quit', () => music.stop())
  registerMusicIpc(music, isTrusted)
  // Ícono de la barra de menú: vive mientras vive la app, salvo que el ajuste lo
  // apague. Al volver, muestra los límites y el sistema de ese momento.
  const setTray = (on: boolean): void => {
    if (!on) {
      tray?.dispose()
      tray = null
      return
    }
    if (tray) return
    tray = new AppTray({
      iconPath: trayIconPath({ isPackaged: app.isPackaged, appPath: app.getAppPath(), resourcesPath: process.resourcesPath }),
      actions: {
        toggleAwake: () => void system.setAwake(!caffeinate.isOn()).catch(() => {}),
        service: (index, action) => void system.service(index, action).catch(() => {}),
        open: () => {
          if (mainWindow && !mainWindow.isDestroyed()) revealWindow(mainWindow)
        },
        quit: () => app.quit()
      }
    })
    tray.start(limits.current())
    void system.notify()
  }
  app.on('will-quit', () => tray?.dispose())
  mainEffects = {
    setTray,
    setDockBadge: (on) => dockBadge.setEnabled(on),
    setMusic: (m) => music.setEnabled(m),
    // Sin el archivo, zsh muestra las sugerencias; con él, no. Síncrono: al
    // arrancar queda listo antes de que se abra la primera consola.
    setSuggestions: (on) => {
      try {
        if (on) rmSync(suggestionsOffFile(), { force: true })
        else writeFileSync(suggestionsOffFile(), '')
      } catch (err) {
        console.error('[sugerencias] no se pudo cambiar el archivo de marca:', err)
      }
    }
  }
  applyMainSettings(settingsStore.current(), null, mainEffects)
  appliedSettings = settingsStore.current()
  // El estado del sistema llega a la ventana aunque el ícono esté apagado.
  void system.notify()
  music.start()
  registerLimitsIpc(limits, isTrusted)
  registerAppIpc(isTrusted, {
    closeWindow: () => {
      // La interfaz la cierra al quedar sin pestañas: no hay nada que confirmar.
      closingWithoutTabs = true
      mainWindow?.close()
    },
    setBusyCount: (n) => {
      busyCount = n
    },
    setDirtyCount: (n) => {
      dirtyCount = n
    },
    notifyClaude: (n) => claudeNotifier.notify(n),
    setAttentionCount: (n) => dockBadge.set(n)
  })
  // Una acción del menú que llega antes de que la interfaz escuche se guarda.
  const menuQueue = new MenuQueue((action) => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('menu:action', action)
  })
  ipcMain.on('menu:ready', (event) => {
    if (isTrusted(event.sender)) menuQueue.markReady()
  })
  Menu.setApplicationMenu(
    buildAppMenu(
      (action) => menuQueue.push(action),
      { isPackaged: app.isPackaged }
    )
  )
  mainWindow = createMainWindow({ renderer: testHooks && process.env.TERMIA_RENDERER === 'dom' ? 'dom' : 'webgl' })
  watchRendererCrash(mainWindow)
  // Al volver de Ajustes por el permiso de Spotify, se intenta leerlo otra vez.
  mainWindow.on('focus', () => music.windowFocused())
  mainWindow.webContents.on('did-start-loading', () => {
    menuQueue.reset()
    // También al recargar sin caída: si no, salir seguiría preguntando por
    // comandos y archivos sin guardar de la interfaz anterior.
    resetRendererCounts()
  })
  mainWindow.on('close', (event) => {
    if (!mainWindow) return
    // Se cerró por quedar sin pestañas: no hay nada que confirmar ni que reabrir.
    if (closingWithoutTabs) {
      layout.freeze(true)
      return
    }
    // Lo que informa la interfaz, más los procesos en primer plano que ve el
    // proceso principal: esto último vale aunque falten las marcas.
    const busy = Math.max(busyCount, ptyManager.foregroundBusyCount())
    const ask = quitMessage(busy, dirtyCount)
    if (ask) {
      const choice = dialog.showMessageBoxSync(mainWindow, {
        type: 'warning',
        buttons: ask.buttons,
        defaultId: 1,
        cancelId: 1,
        message: ask.message,
        detail: ask.detail
      })
      if (choice !== 0) {
        event.preventDefault()
        return
      }
    }
    // El cierre sigue: la foto queda fija con las sesiones de Claude de este
    // momento, antes de que se corten las shells.
    layout.freeze(false)
  })
  mainWindow.on('closed', () => {
    mainWindow = null
  })
})
