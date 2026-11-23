import { test, expect, type ElectronApplication } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { ACTIVE_ROWS, closeApp, launchApp, typeInConsole } from './helpers'

const activeTab = '[data-testid="tab"][data-active="true"]'

// Responde por adelantado el diálogo nativo "Hay comandos en curso":
// 0 = Salir, 1 = Cancelar.
async function answerQuitDialog(app: ElectronApplication, choice: number): Promise<void> {
  await app.evaluate(({ dialog }, c) => {
    ;(dialog as unknown as { showMessageBoxSync: () => number }).showMessageBoxSync = () => c
  }, choice)
}

function pgrep(pattern: string): string {
  try {
    return execFileSync('pgrep', ['-f', pattern], { encoding: 'utf8' }).trim()
  } catch {
    return ''
  }
}

test('⌘Q con un comando en curso y Cancelar no mata las consolas', async () => {
  const { app, win } = await launchApp()
  await expect(win.locator(activeTab)).toContainText('~ · zsh')
  await typeInConsole(win, 'sleep 30\n')
  await expect(win.locator(activeTab)).toContainText('sleep 30')
  await answerQuitDialog(app, 1)
  await app.evaluate(({ app: electronApp }) => electronApp.quit())
  await win.waitForTimeout(300)
  await typeInConsole(win, '\x03')
  await typeInConsole(win, 'echo vivo-$((1+1))\n')
  await expect(win.locator(ACTIVE_ROWS)).toContainText('vivo-2')
  await closeApp(app)
})

test('al salir no quedan procesos huérfanos', async () => {
  const { app, win } = await launchApp()
  await expect(win.locator(activeTab)).toContainText('~ · zsh')
  await typeInConsole(win, 'sleep 3077\n')
  await expect(win.locator(activeTab)).toContainText('sleep 3077')
  await answerQuitDialog(app, 0)
  const closed = app.waitForEvent('close')
  await app.evaluate(({ app: electronApp }) => electronApp.quit())
  await closed
  await expect.poll(() => pgrep('sleep 3077'), { timeout: 5000 }).toBe('')
})

test('después de recargar la interfaz, salir no pregunta por los comandos ni los archivos de la interfaz anterior', async () => {
  const { app, win } = await launchApp()
  let closed = false
  app.on('close', () => (closed = true))
  try {
    await expect(win.locator(activeTab)).toContainText('~ · zsh')
    // Lo que informa una interfaz con dos comandos en curso y un editor sin guardar.
    await win.evaluate(() => {
      window.termia.app.setBusyCount(2)
      window.termia.app.setDirtyCount(1)
    })
    // El diálogo de salida queda anotado y siempre responde Cancelar.
    await app.evaluate(({ dialog }) => {
      const g = globalThis as unknown as { __quitAsked: string[] }
      g.__quitAsked = []
      ;(dialog as unknown as { showMessageBoxSync: (w: unknown, o: { message: string }) => number }).showMessageBoxSync = (_w, o) => {
        g.__quitAsked.push(o.message)
        return 1
      }
    })
    const asked = (): Promise<string[]> => app.evaluate(() => (globalThis as unknown as { __quitAsked: string[] }).__quitAsked)
    const tryClose = (): Promise<void> => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.close())
    // Antes de recargar, cerrar pregunta: el proceso principal tiene los conteos.
    await tryClose()
    await expect.poll(async () => (await asked()).at(-1)).toBe('Hay 2 comandos en curso. 1 archivo sin guardar.')
    const before = (await asked()).length

    // La interfaz se recarga sin caerse: la nueva no tiene comandos ni editores.
    await win.evaluate(() => ((window as unknown as { __anterior: boolean }).__anterior = true))
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.webContents.reload())
    await expect
      .poll(() => win.evaluate(() => (window as unknown as { __anterior?: boolean }).__anterior ?? false).catch(() => true))
      .toBe(false)
    await expect(win.locator(activeTab)).toContainText('~ · zsh')

    await tryClose()
    await expect
      .poll(async () => {
        if (closed) return 'se cerró'
        const now = await asked().catch(() => null)
        return now && now.length > before ? `preguntó: ${now.at(-1)}` : 'esperando'
      })
      .toBe('se cerró')
  } finally {
    if (!closed) await closeApp(app)
  }
})
