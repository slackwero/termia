import { test, expect } from '@playwright/test'
import { ACTIVE_ROWS, clickMenu, closeApp, launchApp, typeInConsole } from './helpers'

const tabs = '[data-testid="tab"]'

test('una consola real responde', async () => {
  const { app, win } = await launchApp()
  await expect(win.locator(ACTIVE_ROWS)).toBeVisible()
  await typeInConsole(win, 'echo hola-$((40+2))\n')
  await expect(win.locator(ACTIVE_ROWS)).toContainText('hola-42')
  await closeApp(app)
})

test('⌘T abre otra pestaña y ⌘W la cierra', async () => {
  const { app, win } = await launchApp()
  await expect(win.locator(tabs)).toHaveCount(1)
  await clickMenu(app, 'new-console')
  await expect(win.locator(tabs)).toHaveCount(2)
  await clickMenu(app, 'close-console')
  await expect(win.locator(tabs)).toHaveCount(1)
  await closeApp(app)
})

test('exit cierra la pestaña y la app sigue viva', async () => {
  const { app, win } = await launchApp()
  await clickMenu(app, 'new-console')
  await expect(win.locator(tabs)).toHaveCount(2)
  await expect(win.locator(ACTIVE_ROWS)).toBeVisible()
  await typeInConsole(win, 'exit\n')
  await expect(win.locator(tabs)).toHaveCount(1)
  await closeApp(app)
})

test('exit en la última pestaña cierra la app', async () => {
  const { app, win } = await launchApp()
  await expect(win.locator(ACTIVE_ROWS)).toBeVisible()
  const closed = app.waitForEvent('close')
  await typeInConsole(win, 'exit\n')
  await closed
})

test('yes no congela la ventana', async () => {
  const { app, win } = await launchApp()
  await expect(win.locator(ACTIVE_ROWS)).toBeVisible()
  await typeInConsole(win, 'yes\n')
  await win.waitForTimeout(1000)
  await win.keyboard.press('Control+c')
  await typeInConsole(win, 'echo listo-$((1+1))\n')
  await expect(win.locator(ACTIVE_ROWS)).toContainText('listo-2', { timeout: 5000 })
  await closeApp(app)
})

test('ocultar la barra lateral y achicar la ventana no rompe', async () => {
  const { app, win } = await launchApp()
  await expect(win.locator(ACTIVE_ROWS)).toBeVisible()
  await clickMenu(app, 'toggle-sidebar')
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setSize(720, 420))
  await typeInConsole(win, 'echo ok-$((3+4))\n')
  await expect(win.locator(ACTIVE_ROWS)).toContainText('ok-7')
  await closeApp(app)
})
