import { test, expect, type Page } from '@playwright/test'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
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

test('con Configuración activa, Limpiar, Explicar y Guardar no tocan la consola', async () => {
  // Con el claude falso: si Explicar se disparara por error, nunca llama al real.
  const { app, win } = await launchApp({ env: { TERMIA_CLAUDE_BIN: resolve(__dirname, 'fixtures/fake-claude.sh') } })
  try {
    await typeInConsole(win, 'echo hola-$((1+1))\n')
    await expect(win.locator(ACTIVE_ROWS)).toContainText('hola-2')
    await typeInConsole(win, 'false\n')
    await clickMenu(app, 'settings')
    await clickMenu(app, 'clear')
    // Explicar (⇧⌘E) y Guardar (⌘S) tampoco: no hay consola ni editor a la vista.
    await clickMenu(app, 'explain-error')
    await clickMenu(app, 'save')
    await expect(win.getByTestId('settings')).toBeVisible()
    await win.locator(CONSOLE_TABS).first().locator('.tab__label').click()
    await expect(win.locator(ACTIVE_ROWS)).toContainText('hola-2')
    // Si Explicar se hubiera pedido para la consola, su panel aparecería al volver a ella.
    await win.waitForTimeout(500)
    await expect(win.getByTestId('explain-panel')).toHaveCount(0)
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

const statusline = (five: number, seven: number) =>
  JSON.stringify({ rate_limits: { five_hour: { used_percentage: five }, seven_day: { used_percentage: seven } } })

test('límites solo como número y ocultos', async () => {
  const { app, win } = await launchApp({ prepare: ({ userData }) => writeFileSync(join(userData, 'claude-statusline.json'), statusline(21, 26)) })
  try {
    const limits = win.getByTestId('limits')
    await expect(limits).toContainText('21 %')
    await expect(limits.locator('.meter__track')).toHaveCount(2)
    await openSettings(app, win)
    await control(win, 'limitsDisplay').getByRole('button', { name: 'Solo número' }).click()
    await expect(limits.locator('.meter__track')).toHaveCount(0)
    await expect(limits).toContainText('5 h')
    await expect(limits).toContainText('21 %')
    await control(win, 'limitsDisplay').getByRole('button', { name: 'Ocultos' }).click()
    await expect(win.getByTestId('limits')).toHaveCount(0)
  } finally {
    await closeApp(app)
  }
})

test('apagar la música la oculta y deja de consultar a Spotify', async () => {
  const MUSIC_ENV = {
    TERMIA_OSASCRIPT_BIN: resolve(__dirname, 'fixtures/fake-osascript.sh'),
    TERMIA_MEDIAREMOTE_BIN: resolve(__dirname, 'fixtures/fake-mediaremote.sh')
  }
  const { app, win, home } = await launchApp({
    env: MUSIC_ENV,
    prepare: ({ home }) => writeFileSync(join(home, 'spotify.txt'), ['playing', 'Mi Ranchito', 'Cardenales', '227000', '61.4'].join('\u001f'))
  })
  try {
    await expect(win.getByTestId('music')).toBeVisible()
    await openSettings(app, win)
    await control(win, 'music').getByRole('switch').click()
    await expect(win.getByTestId('music')).toHaveCount(0)
    const log = join(home, 'spotify-comandos.txt')
    await win.waitForTimeout(500)
    const before = readFileSync(log, 'utf8').length
    await win.waitForTimeout(3000)
    expect(readFileSync(log, 'utf8').length).toBe(before)
  } finally {
    await closeApp(app)
  }
})

test('el tamaño de letra cambia en la consola abierta', async () => {
  const { app, win } = await launchApp()
  try {
    await typeInConsole(win, 'echo listo-$((1+1))\n')
    await expect(win.locator(ACTIVE_ROWS)).toContainText('listo-2')
    const fontSize = () => win.locator('[data-testid="terminal"] .xterm-rows').first().evaluate((el) => getComputedStyle(el).fontSize)
    expect(await fontSize()).toBe('13px')
    await openSettings(app, win)
    await setNumber(win, 'fontSize', '16')
    await expect.poll(fontSize).toBe('16px')
  } finally {
    await closeApp(app)
  }
})

test('achicar las líneas guardadas con una consola llena no la rompe', async () => {
  const { app, win } = await launchApp()
  try {
    await typeInConsole(win, 'seq 1 30000; echo fin-$((1+1))\n')
    await expect(win.locator(ACTIVE_ROWS)).toContainText('fin-2', { timeout: 20_000 })
    await openSettings(app, win)
    await setNumber(win, 'scrollback', '1000')
    await win.locator(CONSOLE_TABS).first().locator('.tab__label').click()
    await typeInConsole(win, 'echo sigue-$((2+3))\n')
    await expect(win.locator(ACTIVE_ROWS)).toContainText('sigue-5')
  } finally {
    await closeApp(app)
  }
})

test('sin atajos del editor, la barra muestra solo el archivo y el cursor', async () => {
  const { app, win, home } = await launchApp()
  try {
    mkdirSync(join(home, 'proyectos', 'demo'), { recursive: true })
    writeFileSync(join(home, 'proyectos', 'demo', 'a.txt'), 'hola\n')
    await typeInConsole(win, 'cd ~/proyectos/demo\n')
    await openSettings(app, win)
    await control(win, 'editorShortcuts').getByRole('switch').click()
    await win.locator(CONSOLE_TABS).first().locator('.tab__label').click()
    await win.getByTestId('toggle-tools').click()
    await win.locator('[data-testid="explorer-row"][data-rel="a.txt"]').click()
    await expect(win.getByTestId('statusbar-file')).toHaveText('a.txt')
    await expect(win.getByTestId('statusbar-cursor')).toBeVisible()
    await expect(win.locator('[data-testid="statusbar-shortcut"]')).toHaveCount(0)
  } finally {
    await closeApp(app)
  }
})

test('con «Cerrar la última consola» apagado, cerrar la última pestaña abre una consola nueva en ~', async () => {
  const { app, win } = await launchApp()
  try {
    await openSettings(app, win)
    await control(win, 'closeOnLastTab').getByRole('switch').click()
    await win.locator(CONSOLE_TABS).first().getByRole('button', { name: /Cerrar la consola/ }).click()
    // Queda solo Configuración; al cerrarla, se abre una consola nueva.
    await expect(win.locator(CONSOLE_TABS)).toHaveCount(0)
    await win.locator(SETTINGS_TAB).getByRole('button', { name: 'Cerrar Configuración' }).click()
    await expect(win.locator(CONSOLE_TABS)).toHaveCount(1)
    await expect(win.locator(CONSOLE_TABS).first()).toContainText('~')
  } finally {
    await closeApp(app)
  }
})

test('con el ajuste encendido, cerrar Configuración siendo la última pestaña cierra TermIA', async () => {
  const { app, win } = await launchApp()
  let closed = false
  try {
    await openSettings(app, win)
    await win.locator(CONSOLE_TABS).first().getByRole('button', { name: /Cerrar la consola/ }).click()
    await expect(win.locator(CONSOLE_TABS)).toHaveCount(0)
    const done = app.waitForEvent('close', { timeout: 10_000 })
    await win.locator(SETTINGS_TAB).getByRole('button', { name: 'Cerrar Configuración' }).click()
    await done
    closed = true
  } finally {
    if (!closed) await closeApp(app)
  }
})
