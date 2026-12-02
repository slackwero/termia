import { test, expect, type Page } from '@playwright/test'
import { ACTIVE_ROWS, clickMenu, closeApp, launchApp, typeInConsole } from './helpers'

// La pestaña Configuración: se abre con ⌘, (menú TermIA › Ajustes…) o con el
// engranaje, y cada ajuste se aplica al instante y se guarda en ajustes.json.
const SETTINGS_TAB = '[data-testid="tab"][data-kind="settings"]'
const CONSOLE_TABS = '[data-testid="tab"][data-kind="console"]'
const setting = (win: Page, key: string) => win.locator(`[data-testid="setting"][data-key="${key}"]`)
const control = (win: Page, key: string) => setting(win, key).getByTestId('setting-control')

// Abre la pestaña con ⌘, cuando ya existe la primera consola (al arrancar, la
// consola nueva se vuelve la activa al terminar de abrirse).
async function openSettings(app: Parameters<typeof clickMenu>[0], win: Page): Promise<void> {
  await expect(win.locator(CONSOLE_TABS)).toHaveCount(1)
  await clickMenu(app, 'settings')
  await expect(win.getByTestId('settings')).toBeVisible()
}

// Escribe un número en su campo y lo confirma con Enter.
async function setNumber(win: Page, key: string, value: string): Promise<void> {
  const input = control(win, key).locator('input')
  await input.fill(value)
  await input.press('Enter')
}

test('⌘, y el engranaje abren la pestaña Configuración, y una segunda vez activan la misma', async () => {
  const { app, win } = await launchApp()
  try {
    await openSettings(app, win)
    await expect(win.locator(SETTINGS_TAB)).toHaveCount(1)
    await expect(win.locator(SETTINGS_TAB)).toHaveAttribute('data-active', 'true')
    await win.locator(CONSOLE_TABS).first().locator('.tab__label').click()
    await expect(win.locator(SETTINGS_TAB)).toHaveAttribute('data-active', 'false')
    await win.getByTestId('open-settings').click()
    await clickMenu(app, 'settings')
    await expect(win.locator(SETTINGS_TAB)).toHaveCount(1)
    await expect(win.locator(SETTINGS_TAB)).toHaveAttribute('data-active', 'true')
    await expect(win.getByTestId('open-settings')).toHaveAttribute('aria-label', 'Configuración')
  } finally {
    await closeApp(app)
  }
})

test('con Configuración activa, Limpiar no toca la consola', async () => {
  const { app, win } = await launchApp()
  try {
    await typeInConsole(win, 'echo hola-$((1+1))\n')
    await expect(win.locator(ACTIVE_ROWS)).toContainText('hola-2')
    await clickMenu(app, 'settings')
    await clickMenu(app, 'clear')
    await win.locator(CONSOLE_TABS).first().locator('.tab__label').click()
    await expect(win.locator(ACTIVE_ROWS)).toContainText('hola-2')
  } finally {
    await closeApp(app)
  }
})

test('⌘W con Configuración activa la cierra y vuelve a la consola', async () => {
  const { app, win } = await launchApp()
  try {
    await openSettings(app, win)
    await clickMenu(app, 'close-console')
    await expect(win.locator(SETTINGS_TAB)).toHaveCount(0)
    await expect(win.locator(CONSOLE_TABS)).toHaveCount(1)
    await expect(win.locator(CONSOLE_TABS)).toHaveAttribute('data-active', 'true')
  } finally {
    await closeApp(app)
  }
})

test('un cambio se guarda y sobrevive a cerrar y abrir TermIA', async () => {
  const first = await launchApp()
  const dirs = { home: first.home, userData: first.userData }
  try {
    await openSettings(first.app, first.win)
    await setNumber(first.win, 'fontSize', '15')
    await expect(control(first.win, 'fontSize').locator('input')).toHaveValue('15')
  } finally {
    await closeApp(first.app)
  }
  const second = await launchApp({ dirs })
  try {
    await openSettings(second.app, second.win)
    await expect(control(second.win, 'fontSize').locator('input')).toHaveValue('15')
  } finally {
    await closeApp(second.app)
  }
})

test('Restablecer vuelve al valor por omisión y desaparece', async () => {
  const { app, win } = await launchApp()
  try {
    await openSettings(app, win)
    await expect(setting(win, 'trayIcon').getByTestId('setting-reset')).toHaveCount(0)
    await control(win, 'trayIcon').getByRole('switch').click()
    await expect(control(win, 'trayIcon').getByRole('switch')).toHaveAttribute('aria-checked', 'false')
    await setting(win, 'trayIcon').getByTestId('setting-reset').click()
    await expect(control(win, 'trayIcon').getByRole('switch')).toHaveAttribute('aria-checked', 'true')
    await expect(setting(win, 'trayIcon').getByTestId('setting-reset')).toHaveCount(0)
  } finally {
    await closeApp(app)
  }
})

test('el interlineado se muestra con coma, y un valor inválido vuelve al anterior', async () => {
  const { app, win } = await launchApp()
  try {
    await openSettings(app, win)
    const input = control(win, 'lineHeight').locator('input')
    await expect(input).toHaveValue('1,25')
    await setNumber(win, 'lineHeight', '1,5')
    await expect(input).toHaveValue('1,5')
    await setNumber(win, 'lineHeight', '7')
    await expect(input).toHaveValue('1,5')
  } finally {
    await closeApp(app)
  }
})

test('el sonido se ve desactivado sin notificación, y Spotify y YouTube Music sin música', async () => {
  const { app, win } = await launchApp()
  try {
    await openSettings(app, win)
    await control(win, 'notifications').getByRole('switch').click()
    await expect(control(win, 'notificationSound').getByRole('switch')).toBeDisabled()
    await control(win, 'music').getByRole('switch').click()
    await expect(control(win, 'musicSpotify').getByRole('switch')).toBeDisabled()
    await expect(control(win, 'musicYoutube').getByRole('switch')).toBeDisabled()
  } finally {
    await closeApp(app)
  }
})
