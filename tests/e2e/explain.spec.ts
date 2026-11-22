import { test, expect } from '@playwright/test'
import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { clickMenu, closeApp, launchApp, typeInConsole } from './helpers'

const button = '[data-testid="statusbar-explain"]'
const panel = '[data-testid="explain-panel"]'

// El claude falso guarda su entrada en $HOME/entrada-claude.txt (ver el script).
const FAKE_ENV = { TERMIA_CLAUDE_BIN: resolve(__dirname, 'fixtures/fake-claude.sh') }
const logOf = (home: string): string => join(home, 'entrada-claude.txt')

const FAILING = 'ls /no/existe/termia; echo glpat-abcdefghijklmnopqrst; false\n'

test('explica el último error sin mandar secretos, y Escape cierra el panel', async () => {
  const { app, win, home } = await launchApp({ env: FAKE_ENV })
  const log = logOf(home)
  try {
    await typeInConsole(win, FAILING)
    await expect(win.locator(button)).toBeVisible()
    await win.locator(button).click()
    await expect(win.locator(panel)).toContainText('EXPLICACIÓN FALSA')
    const sent = readFileSync(log, 'utf8')
    expect(sent).toContain('No such file or directory')
    expect(sent).toContain('[oculto]')
    expect(sent).not.toContain('glpat-abcdefghijklmnopqrst')

    await win.keyboard.press('Escape')
    await expect(win.locator(panel)).toHaveCount(0)

    await typeInConsole(win, 'true\n')
    await expect(win.locator(button)).toHaveCount(0)
  } finally {
    await closeApp(app)
  }
})

test('⇧⌘E abre el panel desde el menú', async () => {
  const { app, win } = await launchApp({ env: FAKE_ENV })
  try {
    await typeInConsole(win, 'false\n')
    await expect(win.locator(button)).toBeVisible()
    await clickMenu(app, 'explain-error')
    await expect(win.locator(panel)).toContainText('EXPLICACIÓN FALSA')
  } finally {
    await closeApp(app)
  }
})

test('el código 130 (Ctrl-C) no ofrece explicar, y el menú no hace nada sin error', async () => {
  const { app, win, home } = await launchApp({ env: FAKE_ENV })
  const log = logOf(home)
  try {
    await typeInConsole(win, 'sh -c "exit 130"\n')
    await expect(win.locator('[data-testid="statusbar-last"]')).toContainText('130')
    await expect(win.locator(button)).toHaveCount(0)
    await clickMenu(app, 'explain-error')
    await expect(win.locator(panel)).toHaveCount(0)
    expect(existsSync(log)).toBe(false)
  } finally {
    await closeApp(app)
  }
})
