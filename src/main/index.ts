import { app } from 'electron'
import { createMainWindow } from './window'

// Solo para las pruebas: permite usar una carpeta de datos temporal.
const userDataOverride = process.env.TERMIA_USER_DATA_DIR
if (userDataOverride) app.setPath('userData', userDataOverride)

// Ninguna página puede abrir ventanas, navegar ni incrustar otras páginas.
app.on('web-contents-created', (_event, contents) => {
  contents.on('will-attach-webview', (event) => event.preventDefault())
  contents.on('will-navigate', (event) => event.preventDefault())
  contents.setWindowOpenHandler(() => ({ action: 'deny' }))
})

app.on('window-all-closed', () => app.quit())

void app.whenReady().then(() => {
  createMainWindow()
})
