import { test, expect, type ElectronApplication, type Page } from '@playwright/test'
import { ACTIVE_ROWS, clickMenu, closeApp, launchApp, typeInConsole } from './helpers'

// Los estados de Claude Code se simulan con printf: las pruebas nunca ejecutan el
// claude real. Cada comando queda corriendo (sleep) como lo haría claude, porque
// al volver el prompt la consola da por terminada la sesión.

const TABS = '[data-testid="tab"]'
const ACTIVE_TAB = '[data-testid="tab"][data-active="true"]'
const DOT = '[data-testid="tab-claude"]'

const b64 = (s: string): string => Buffer.from(s, 'utf8').toString('base64')
const status = (fields: string): string => `printf '\\e]7501;${fields}\\a'`

// Las notificaciones se registran en vez de mostrarse.
async function recordNotifications(app: ElectronApplication): Promise<void> {
  await app.evaluate(({ Notification }) => {
    const g = globalThis as unknown as { __avisos: { title: string; body: string }[] }
    g.__avisos = []
    Notification.prototype.show = function (this: { title: string; body: string }) {
      g.__avisos.push({ title: this.title, body: this.body })
    }
  })
}

const notifications = (app: ElectronApplication): Promise<{ title: string; body: string }[]> =>
  app.evaluate(() => (globalThis as unknown as { __avisos: { title: string; body: string }[] }).__avisos)

const badge = (app: ElectronApplication): Promise<number> => app.evaluate(({ app }) => app.getBadgeCount())

const focusWindow = (win: Page): Promise<void> => win.evaluate(() => void window.dispatchEvent(new Event('focus')))

test('contesta la pregunta de Claude Code antes que la de DA1', async () => {
  const { app, win } = await launchApp()
  try {
    await expect(win.locator(ACTIVE_TAB)).toContainText('zsh')
    await typeInConsole(win, `printf '\\e]7501;?\\a\\e[c'; read -t 2 -s -r -d c r; print -r -- "R=\${\${r//$'\\e'/<ESC>}//$'\\a'/<BEL>}"\n`)
    await expect(win.locator(ACTIVE_ROWS)).toContainText('R=<ESC>]7501;?<BEL><ESC>[?')
  } finally {
    await closeApp(app)
  }
})

test('te necesita en la consola a la vista: punto ámbar y Dock, sin notificación', async () => {
  const { app, win } = await launchApp()
  try {
    await recordNotifications(app)
    await expect(win.locator(ACTIVE_TAB)).toContainText('zsh')
    await focusWindow(win)
    const fields = `state=blocked:app=claude-code:kind=permission:title=${b64('Demo de avisos')}:msg=${b64('Bash(npm test)')}`
    await typeInConsole(win, `${status(fields)}; sleep 30\n`)
    const dot = win.locator(`${ACTIVE_TAB} ${DOT}`)
    await expect(dot).toHaveAttribute('data-state', 'blocked')
    await expect(dot).toHaveAttribute('title', 'Claude te necesita: permiso — Bash(npm test)')
    await expect(win.locator(ACTIVE_TAB)).toContainText('Demo de avisos')
    await expect.poll(() => badge(app)).toBe(1)
    expect(await notifications(app)).toEqual([])
    // Si claude sale sin avisar (Ctrl-C), el prompt limpia el punto y el Dock.
    await win.keyboard.press('Control+c')
    await expect(win.locator(`${ACTIVE_TAB} ${DOT}`)).toHaveCount(0)
    await expect.poll(() => badge(app)).toBe(0)
  } finally {
    await closeApp(app)
  }
})

test('terminó en otra pestaña: notificación, punto verde y Dock; al mirarla se apagan', async () => {
  const { app, win } = await launchApp()
  try {
    await recordNotifications(app)
    await expect(win.locator(ACTIVE_TAB)).toContainText('zsh')
    await focusWindow(win)
    await typeInConsole(win, `sleep 2; ${status(`state=done:app=claude-code:msg=${b64('Listo')}`)}; sleep 30\n`)
    await clickMenu(app, 'new-console')
    await expect(win.locator(TABS)).toHaveCount(2)
    const first = win.locator(TABS).nth(0)
    await expect(first.locator(DOT)).toHaveAttribute('data-state', 'done', { timeout: 8000 })
    await expect.poll(() => notifications(app)).toEqual([expect.objectContaining({ body: 'Listo' })])
    expect((await notifications(app))[0]?.title).toMatch(/^Claude terminó · /)
    await expect.poll(() => badge(app)).toBe(1)
    await first.locator('.tab__label').click()
    await expect(first.locator(DOT)).toHaveCount(0)
    await expect.poll(() => badge(app)).toBe(0)
  } finally {
    await closeApp(app)
  }
})

test('clear apaga el punto y el Dock', async () => {
  const { app, win } = await launchApp()
  try {
    await recordNotifications(app)
    await expect(win.locator(ACTIVE_TAB)).toContainText('zsh')
    await focusWindow(win)
    await typeInConsole(win, `${status('state=blocked:app=claude-code:kind=question')}; sleep 1; ${status('state=clear')}; sleep 30\n`)
    await expect(win.locator(`${ACTIVE_TAB} ${DOT}`)).toHaveAttribute('data-state', 'blocked')
    await expect(win.locator(`${ACTIVE_TAB} ${DOT}`)).toHaveCount(0, { timeout: 5000 })
    await expect.poll(() => badge(app)).toBe(0)
  } finally {
    await closeApp(app)
  }
})
