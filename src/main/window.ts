import { app, BrowserWindow } from 'electron'
import { homedir } from 'node:os'
import { join } from 'node:path'

// La ventana principal. Toda la seguridad de la interfaz se fija aquí:
// la interfaz no tiene acceso a Node y solo ve la API del preload.
export function createMainWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 720,
    minHeight: 420,
    title: 'TermIA',
    titleBarStyle: 'hiddenInset',
    backgroundColor: '#0F1115',
    show: false,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true,
      // El renderer DOM deja el texto de la consola en la página; las pruebas lo usan.
      // La carpeta personal sirve para abreviar rutas con ~ en la interfaz.
      additionalArguments: [
        `--termia-renderer=${process.env.TERMIA_RENDERER === 'dom' ? 'dom' : 'webgl'}`,
        `--termia-home=${homedir()}`
      ]
    }
  })

  win.webContents.on('will-navigate', (event) => event.preventDefault())
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.once('ready-to-show', () => win.show())

  // La URL del servidor de desarrollo solo se acepta sin empaquetar: en la app
  // instalada, una variable de entorno no puede hacer que cargue otra página.
  const devUrl = process.env.ELECTRON_RENDERER_URL
  if (!app.isPackaged && devUrl) {
    void win.loadURL(devUrl)
  } else {
    void win.loadFile(join(__dirname, '../renderer/index.html'))
  }
  return win
}
