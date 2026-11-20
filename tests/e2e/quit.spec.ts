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
