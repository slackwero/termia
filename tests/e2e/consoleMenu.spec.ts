import { test, expect, type Page } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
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
    await win.getByRole('button', { name: 'Fijar pestaña' }).click()
    // La tercera (la activa) queda primera, con su alfiler, y encabeza «Fijadas».
    await expect(win.locator(tabs).first()).toHaveAttribute('data-active', 'true')
    await expect(win.locator(tabs).first().getByTestId('pin')).toBeVisible()
    await expect(win.locator('[data-testid="view-consoles"] .routes__subtitle').first()).toHaveText('Fijadas')
    // Desfijar desde el mismo menú.
    const pinnedRow = win.locator(items).first()
    await pinnedRow.hover()
    await pinnedRow.getByRole('button', { name: /^Opciones de la consola/ }).click()
    await win.getByRole('button', { name: 'Desfijar pestaña' }).click()
    await expect(win.locator(`${tabs} [data-testid="pin"]`)).toHaveCount(0)
  } finally {
    await closeApp(app)
  }
})

test('el color del menú pinta las pestañas del proyecto y se guarda', async () => {
  const { app, win, userData } = await launchApp({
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
    await win.getByRole('button', { name: 'Color rosa' }).click()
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
})

test('«Renombrar pestaña» desde la fila cambia el nombre', async () => {
  const { app, win } = await launchApp()
  try {
    await expect(win.locator(activeTab)).toContainText('zsh')
    await showConsoles(win)
    const row = win.locator(items).first()
    await row.hover()
    await row.getByRole('button', { name: /^Opciones de la consola/ }).click()
    await win.getByRole('button', { name: 'Renombrar pestaña' }).click()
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
    await expect(win.getByRole('button', { name: 'Copiar rama' })).toBeDisabled()
    await win.getByRole('button', { name: 'Copiar carpeta' }).click()
    await expect.poll(() => app.evaluate(({ clipboard }) => clipboard.readText())).toBe(home)
    await win.locator(tabs).first().locator('.tab__label').click({ button: 'right' })
    await win.getByRole('button', { name: 'Cerrar pestaña' }).click()
    await expect(win.locator(tabs)).toHaveCount(1)
  } finally {
    await closeApp(app)
  }
})
