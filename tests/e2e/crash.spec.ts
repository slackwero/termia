import { test, expect } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { closeApp, launchApp, typeInConsole } from './helpers'

const activeTab = '[data-testid="tab"][data-active="true"]'

function pgrep(pattern: string): string {
  try {
    return execFileSync('pgrep', ['-f', pattern], { encoding: 'utf8' }).trim()
  } catch {
    return ''
  }
}

test('si la interfaz se cae, se recarga con una consola nueva y sin procesos viejos', async () => {
  const { app, win } = await launchApp()
  await expect(win.locator(activeTab)).toContainText('~ · zsh')
  await typeInConsole(win, 'sleep 3091\n')
  await expect(win.locator(activeTab)).toContainText('sleep 3091')
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.webContents.forcefullyCrashRenderer())
  // Las consolas de la interfaz caída se cierran: no quedan procesos huérfanos.
  await expect.poll(() => pgrep('sleep 3091'), { timeout: 8000 }).toBe('')
  // Y la ventana vuelve con una consola nueva. La página de Playwright queda
  // marcada como caída, así que se le pregunta a la ventana desde el proceso principal.
  await expect
    .poll(
      () =>
        app.evaluate(({ BrowserWindow }, selector) => {
          const w = BrowserWindow.getAllWindows()[0]
          if (!w || w.webContents.isCrashed()) return null
          return w.webContents.executeJavaScript(`document.querySelector(${JSON.stringify(selector)})?.textContent ?? null`)
        }, activeTab),
      { timeout: 15_000 }
    )
    .toContain('zsh')
  await closeApp(app)
})
