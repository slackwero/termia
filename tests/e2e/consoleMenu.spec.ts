import { test, expect, type Page } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { clickMenu, closeApp, launchApp, typeInConsole } from './helpers'

const tabs = '[data-testid="tab"]'
const activeTab = '[data-testid="tab"][data-active="true"]'
const items = '[data-testid="view-consoles"] li'

async function showConsoles(win: Page): Promise<void> {
  await win.getByRole('button', { name: 'Consolas', exact: true }).click()
  await expect(win.locator('[data-testid="view-consoles"]')).toBeVisible()
}

test('el × de una fila de Consolas cierra esa consola', async () => {
  const { app, win } = await launchApp()
  try {
    await expect(win.locator(activeTab)).toContainText('zsh')
    await clickMenu(app, 'new-console')
    await expect(win.locator(tabs)).toHaveCount(2)
    await showConsoles(win)
    const first = win.locator(items).first()
    await first.hover()
    await first.getByRole('button', { name: /^Cerrar la consola/ }).click()
    await expect(win.locator(tabs)).toHaveCount(1)
    await expect(win.locator(items)).toHaveCount(1)
  } finally {
    await closeApp(app)
  }
})

test('el ⋮ de una fila abre el menú y «Fijar pestaña» la pasa primero', async () => {
  const { app, win } = await launchApp()
  try {
    await expect(win.locator(activeTab)).toContainText('zsh')
    await clickMenu(app, 'new-console')
    await clickMenu(app, 'new-console')
    await expect(win.locator(tabs)).toHaveCount(3)
    await showConsoles(win)
    const last = win.locator(items).last()
    await last.hover()
    await last.getByRole('button', { name: /^Opciones de la consola/ }).click()
    await win.getByRole('menuitem', { name: 'Fijar pestaña' }).click()
    // La tercera (la activa) queda primera, con su alfiler, y encabeza «Fijadas».
    await expect(win.locator(tabs).first()).toHaveAttribute('data-active', 'true')
    await expect(win.locator(tabs).first().getByTestId('pin')).toBeVisible()
    await expect(win.locator('[data-testid="view-consoles"] .routes__subtitle').first()).toHaveText('Fijadas')
    // Desfijar desde el mismo menú.
    const pinnedRow = win.locator(items).first()
    await pinnedRow.hover()
    await pinnedRow.getByRole('button', { name: /^Opciones de la consola/ }).click()
    await win.getByRole('menuitem', { name: 'Desfijar pestaña' }).click()
    await expect(win.locator(`${tabs} [data-testid="pin"]`)).toHaveCount(0)
  } finally {
    await closeApp(app)
  }
})

test('el color del menú pinta las pestañas del proyecto y se guarda', async () => {
  const { app, win, home, userData } = await launchApp({
    prepare: ({ home }) => {
      const dir = join(home, 'proyectos', 'demo')
      mkdirSync(dir, { recursive: true })
      execFileSync('git', ['init', '-q', dir])
    }
  })
  try {
    await expect(win.locator(activeTab)).toContainText('zsh')
    await typeInConsole(win, 'cd ~/proyectos/demo\n')
    await expect(win.locator(activeTab)).toContainText('demo · zsh')
    await showConsoles(win)
    // La fila cambia de grupo al resolverse el proyecto: se espera a que esté en demo.
    await expect(win.locator('[data-testid="view-consoles"] .routes__subtitle')).toHaveText(['demo'])
    const row = win.locator(items).first()
    await row.hover()
    await row.getByRole('button', { name: /^Opciones de la consola/ }).click()
    await win.getByRole('menuitemradio', { name: 'Color rosa' }).click()
    await expect(win.locator(`${activeTab} [data-testid="tab-color"]`)).toHaveCSS('background-color', 'rgb(247, 143, 179)')
    await expect
      .poll(() => {
        try {
          return Object.values(JSON.parse(readFileSync(join(userData, 'colors.json'), 'utf8')) as Record<string, string>)
        } catch {
          return []
        }
      })
      .toEqual(['#F78FB3'])
  } finally {
    await closeApp(app)
  }
  // Al volver a abrir TermIA con la misma carpeta de datos, el proyecto sigue rosa.
  const again = await launchApp({ dirs: { home, userData } })
  try {
    await expect(again.win.locator(activeTab)).toContainText('zsh')
    await typeInConsole(again.win, 'cd ~/proyectos/demo\n')
    await expect(again.win.locator(activeTab)).toContainText('demo · zsh')
    await expect(again.win.locator(`${activeTab} [data-testid="tab-color"]`)).toHaveCSS('background-color', 'rgb(247, 143, 179)')
  } finally {
    await closeApp(again.app)
  }
})

test('«Renombrar pestaña» desde la fila cambia el nombre', async () => {
  const { app, win } = await launchApp()
  try {
    await expect(win.locator(activeTab)).toContainText('zsh')
    await showConsoles(win)
    const row = win.locator(items).first()
    await row.hover()
    await row.getByRole('button', { name: /^Opciones de la consola/ }).click()
    await win.getByRole('menuitem', { name: 'Renombrar pestaña' }).click()
    const input = row.getByRole('textbox', { name: 'Nombre de la consola' })
    await input.fill('mi-consola')
    await input.press('Enter')
    await expect(win.locator(activeTab)).toContainText('mi-consola')
    await expect(row).toContainText('mi-consola')
  } finally {
    await closeApp(app)
  }
})

test('clic derecho en una pestaña abre el menú de la consola: copiar carpeta y cerrar', async () => {
  const { app, win, home } = await launchApp()
  try {
    await expect(win.locator(activeTab)).toContainText('~ · zsh')
    await clickMenu(app, 'new-console')
    await expect(win.locator(tabs)).toHaveCount(2)
    await win.locator(tabs).first().locator('.tab__label').click({ button: 'right' })
    // Fuera de un repo no hay rama que copiar.
    await expect(win.getByRole('menuitem', { name: 'Copiar rama' })).toBeDisabled()
    await win.getByRole('menuitem', { name: 'Copiar carpeta' }).click()
    await expect.poll(() => app.evaluate(({ clipboard }) => clipboard.readText())).toBe(home)
    await win.locator(tabs).first().locator('.tab__label').click({ button: 'right' })
    await win.getByRole('menuitem', { name: 'Cerrar pestaña' }).click()
    await expect(win.locator(tabs)).toHaveCount(1)
  } finally {
    await closeApp(app)
  }
})

const menu = '[data-testid="console-menu"]'

test('Escape con el panel de explicación abierto cierra primero el menú de la consola', async () => {
  const { app, win } = await launchApp({ env: { TERMIA_CLAUDE_BIN: resolve(__dirname, 'fixtures/fake-claude.sh') } })
  try {
    await typeInConsole(win, 'false\n')
    await win.locator('[data-testid="statusbar-explain"]').click()
    await expect(win.locator('[data-testid="explain-panel"]')).toContainText('EXPLICACIÓN FALSA')
    await win.locator(tabs).first().locator('.tab__label').click({ button: 'right' })
    await expect(win.locator(menu)).toBeVisible()
    await win.keyboard.press('Escape')
    await expect(win.locator(menu)).toHaveCount(0)
    await expect(win.locator('[data-testid="explain-panel"]')).toBeVisible()
    await win.keyboard.press('Escape')
    await expect(win.locator('[data-testid="explain-panel"]')).toHaveCount(0)
  } finally {
    await closeApp(app)
  }
})

test('un segundo clic en ⋮ cierra su menú', async () => {
  const { app, win } = await launchApp()
  try {
    await expect(win.locator(activeTab)).toContainText('zsh')
    await showConsoles(win)
    const row = win.locator(items).first()
    await row.hover()
    const dots = row.getByRole('button', { name: /^Opciones de la consola/ })
    await dots.click()
    await expect(win.locator(menu)).toBeVisible()
    await dots.click()
    await expect(win.locator(menu)).toHaveCount(0)
  } finally {
    await closeApp(app)
  }
})

test('con el teclado: Enter en ⋮ enfoca la primera opción, las flechas recorren y Escape vuelve a ⋮', async () => {
  const { app, win } = await launchApp()
  try {
    await expect(win.locator(activeTab)).toContainText('~ · zsh')
    await showConsoles(win)
    const dots = win.locator(items).first().getByRole('button', { name: /^Opciones de la consola/ })
    await dots.focus()
    await win.keyboard.press('Enter')
    await expect(win.getByRole('menu')).toBeVisible()
    await expect(win.getByRole('menuitem', { name: 'Fijar pestaña' })).toBeFocused()
    // Fuera de un repo, «Copiar rama» está deshabilitada: la flecha la salta.
    await win.keyboard.press('ArrowDown')
    await expect(win.getByRole('menuitem', { name: 'Copiar carpeta' })).toBeFocused()
    await win.keyboard.press('ArrowUp')
    await expect(win.getByRole('menuitem', { name: 'Fijar pestaña' })).toBeFocused()
    await win.keyboard.press('End')
    await expect(win.getByRole('menuitemradio', { name: 'Color coral' })).toBeFocused()
    await win.keyboard.press('ArrowDown')
    await expect(win.getByRole('menuitem', { name: 'Fijar pestaña' })).toBeFocused()
    await win.keyboard.press('Escape')
    await expect(win.locator(menu)).toHaveCount(0)
    await expect(dots).toBeFocused()
  } finally {
    await closeApp(app)
  }
})

test('al renombrar desde la fila, la fila no reserva lugar para ⋮ y ×, y con Enter el foco vuelve a ella', async () => {
  const { app, win } = await launchApp()
  try {
    await expect(win.locator(activeTab)).toContainText('zsh')
    await showConsoles(win)
    const item = win.locator(items).first()
    await item.hover()
    await item.getByRole('button', { name: /^Opciones de la consola/ }).click()
    await win.getByRole('menuitem', { name: 'Renombrar pestaña' }).click()
    const input = item.getByRole('textbox', { name: 'Nombre de la consola' })
    await expect(input).toBeFocused()
    await expect(item.getByTestId('console-row')).toHaveCSS('padding-right', '16px')
    await input.fill('otra')
    await input.press('Enter')
    await expect(item.getByTestId('console-row')).toBeFocused()
  } finally {
    await closeApp(app)
  }
})

test('«Abrir en Finder» abre la carpeta en la que está la consola', async () => {
  const { app, win, home } = await launchApp({
    prepare: ({ home }) => mkdirSync(join(home, 'proyectos', 'demo'), { recursive: true })
  })
  try {
    await app.evaluate(({ shell }) => {
      const opened: string[] = []
      ;(globalThis as unknown as { __opened: string[] }).__opened = opened
      shell.openPath = async (p: string) => {
        opened.push(p)
        return ''
      }
    })
    await expect(win.locator(activeTab)).toContainText('zsh')
    await typeInConsole(win, 'cd ~/proyectos/demo\n')
    await expect(win.locator(activeTab)).toContainText('demo · zsh')
    await win.locator(tabs).first().locator('.tab__label').click({ button: 'right' })
    await win.getByRole('menuitem', { name: 'Abrir en Finder' }).click()
    await expect
      .poll(() => app.evaluate(() => (globalThis as unknown as { __opened: string[] }).__opened))
      .toEqual([join(home, 'proyectos', 'demo')])
  } finally {
    await closeApp(app)
  }
})
