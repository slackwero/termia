import { app, dialog, Menu, type BrowserWindow, type WebContents } from 'electron'
import { existsSync, statSync } from 'node:fs'
import { homedir, userInfo } from 'node:os'
import * as pty from 'node-pty'
import { limitsFile, userDataDir } from './paths'
import { registerAppIpc, registerLimitsIpc, registerProjectsIpc, registerPtyIpc, registerRoutesIpc } from './ipc'
import { ClaudeLimitsWatcher } from './limits/ClaudeLimitsWatcher'
import { buildAppMenu } from './menu'
import { ProjectResolver, defaultRunGit } from './projects/ProjectResolver'
import { RoutesStore } from './store/RoutesStore'
import { PtyManager } from './pty/PtyManager'
import { buildShellEnv, childBaseEnv, integrationDir } from './pty/shellEnv'
import { createMainWindow } from './window'

// TERMIA_USER_DATA_DIR existe solo para las pruebas: una carpeta de datos temporal.
const userDataOverride = process.env.TERMIA_USER_DATA_DIR
app.setPath(
  'userData',
  userDataDir({ isPackaged: app.isPackaged, appData: app.getPath('appData'), override: userDataOverride })
)

let mainWindow: BrowserWindow | null = null
// Consolas con un comando en curso, según la interfaz.
let busyCount = 0
// La interfaz pidió cerrar porque se quedó sin consolas.
let closingWithoutConsoles = false

function userShell(): string {
  try {
    const shell = userInfo().shell
    if (shell && shell.startsWith('/')) return shell
  } catch {
    // Sin información del usuario: se usa zsh.
  }
  return '/bin/zsh'
}

function resolveCwd(cwd: string | undefined): string {
  if (cwd && existsSync(cwd) && statSync(cwd).isDirectory()) return cwd
  return homedir()
}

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
      nonce
    }),
  resolveCwd
})

// Ninguna página puede abrir ventanas, navegar ni incrustar otras páginas.
app.on('web-contents-created', (_event, contents) => {
  contents.on('will-attach-webview', (event) => event.preventDefault())
  contents.on('will-navigate', (event) => event.preventDefault())
  contents.setWindowOpenHandler(() => ({ action: 'deny' }))
})

app.on('window-all-closed', () => app.quit())
// will-quit llega cuando la salida ya es definitiva: después de que la ventana
// aceptó cerrarse. En before-quit sería demasiado pronto, porque el diálogo
// "Hay comandos en curso" todavía puede cancelarla.
app.on('will-quit', () => ptyManager.disposeAll())

void app.whenReady().then(() => {
  const isTrusted = (sender: WebContents): boolean =>
    !!mainWindow && !mainWindow.isDestroyed() && sender.id === mainWindow.webContents.id
  registerPtyIpc(ptyManager, isTrusted)
  registerProjectsIpc(new ProjectResolver({ runGit: defaultRunGit, home: homedir() }), isTrusted)
  registerRoutesIpc(new RoutesStore(app.getPath('userData')), isTrusted, (snapshot) => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('routes:changed', snapshot)
  })
  const limits = new ClaudeLimitsWatcher(
    limitsFile({ appData: app.getPath('appData'), override: userDataOverride }),
    (snapshot) => {
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('limits:changed', snapshot)
    }
  )
  limits.start()
  app.on('will-quit', () => limits.stop())
  registerLimitsIpc(limits, isTrusted)
  registerAppIpc(isTrusted, {
    closeWindow: () => {
      // La interfaz la cierra al quedar sin consolas: no hay nada que confirmar.
      closingWithoutConsoles = true
      mainWindow?.close()
    },
    setBusyCount: (n) => {
      busyCount = n
    }
  })
  Menu.setApplicationMenu(
    buildAppMenu(
      (action) => {
        if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('menu:action', action)
      },
      { isPackaged: app.isPackaged }
    )
  )
  mainWindow = createMainWindow()
  mainWindow.on('close', (event) => {
    if (closingWithoutConsoles || !mainWindow) return
    // Lo que informa la interfaz, más los procesos en primer plano que ve el
    // proceso principal: esto último vale aunque falten las marcas.
    const busy = Math.max(busyCount, ptyManager.foregroundBusyCount())
    if (busy === 0) return
    const choice = dialog.showMessageBoxSync(mainWindow, {
      type: 'warning',
      buttons: ['Salir', 'Cancelar'],
      defaultId: 1,
      cancelId: 1,
      message: busy === 1 ? 'Hay 1 comando en curso.' : `Hay ${busy} comandos en curso.`,
      detail: '¿Salir igual?'
    })
    if (choice !== 0) event.preventDefault()
  })
  mainWindow.on('closed', () => {
    mainWindow = null
  })
})
