import { test, expect, type Page } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { closeApp, launchApp, typeInConsole } from './helpers'

const tabs = '[data-testid="tab"]'
const activeTab = '[data-testid="tab"][data-active="true"]'
const favorites = '[data-testid="favorites"] [data-testid="route"]'
const recents = '[data-testid="recents"] [data-testid="route"]'

function makeRepo(home: string, name: string): string {
  const dir = join(home, 'proyectos', name)
  mkdirSync(dir, { recursive: true })
  execFileSync('git', ['init', '-q', dir])
  return dir
}

async function addDemoFavorite(win: Page): Promise<void> {
  // Antes de escribir, la consola tiene que estar lista: si no, el cd se pierde.
  await expect(win.locator('[data-testid="tab"][data-active="true"]')).toContainText('zsh')
  await typeInConsole(win, 'cd ~/proyectos/demo\n')
  await expect(win.locator(activeTab)).toContainText('demo · zsh')
  // Se agrega desde Recientes, con el clic derecho.
  await win.locator(recents).filter({ hasText: 'demo' }).click({ button: 'right' })
  await win.getByRole('menuitem', { name: 'Agregar a Favoritas' }).click()
  await expect(win.locator(favorites)).toContainText(['demo'])
}

test('Historial no tiene el botón para agregar una ruta', async () => {
  const { app, win } = await launchApp()
  await expect(win.locator('[data-testid="view-routes"]').getByRole('heading', { name: 'HISTORIAL' })).toBeVisible()
  await expect(win.getByRole('button', { name: 'Agregar ruta favorita' })).toHaveCount(0)
  await expect(win.locator('[data-testid="view-routes"] .routes__header button')).toHaveCount(0)
  await closeApp(app)
})

test('clic derecho en una reciente la agrega a Favoritas', async () => {
  const { app, win } = await launchApp({ prepare: ({ home }) => makeRepo(home, 'demo') })
  await addDemoFavorite(win)
  await expect(win.locator(favorites).first()).toContainText('~/proyectos/demo')
  await expect(win.locator(recents).filter({ hasText: 'demo' })).toHaveCount(0)
  await closeApp(app)
})

test('«Abrir en esta consola» del menú de una reciente hace cd en la activa', async () => {
  const { app, win } = await launchApp({ prepare: ({ home }) => makeRepo(home, 'demo') })
  await expect(win.locator(activeTab)).toContainText('zsh')
  await typeInConsole(win, 'cd ~/proyectos/demo\n')
  await expect(win.locator(activeTab)).toContainText('demo · zsh')
  await typeInConsole(win, 'cd ~\n')
  await expect(win.locator(activeTab)).toContainText('~ · zsh')
  await win.locator(recents).filter({ hasText: 'demo' }).click({ button: 'right' })
  await win.getByRole('menuitem', { name: 'Abrir en esta consola' }).click()
  await expect(win.locator(activeTab)).toContainText('demo · zsh')
  await expect(win.locator(tabs)).toHaveCount(1)
  await closeApp(app)
})

test('⌘ clic en una favorita hace cd en la consola activa', async () => {
  const { app, win } = await launchApp({ prepare: ({ home }) => makeRepo(home, 'demo') })
  await addDemoFavorite(win)
  await typeInConsole(win, 'cd ~\n')
  await expect(win.locator(activeTab)).toContainText('~ · zsh')
  await win.locator(favorites).first().click({ modifiers: ['Meta'] })
  await expect(win.locator(activeTab)).toContainText('demo · zsh')
  await expect(win.locator(tabs)).toHaveCount(1)
  await closeApp(app)
})

test('⌘ clic con texto escrito abre una consola nueva', async () => {
  const { app, win } = await launchApp({ prepare: ({ home }) => makeRepo(home, 'demo') })
  await addDemoFavorite(win)
  await typeInConsole(win, 'cd ~\n')
  await expect(win.locator(activeTab)).toContainText('~ · zsh')
  await typeInConsole(win, 'ech')
  await win.locator(favorites).first().click({ modifiers: ['Meta'] })
  await expect(win.locator(tabs)).toHaveCount(2)
  await expect(win.locator(activeTab)).toContainText('demo · zsh')
  await expect(win.locator(tabs).first()).toContainText('~ · zsh')
  await closeApp(app)
})

test('lo escrito durante un comando no recibe el cd', async () => {
  const { app, win } = await launchApp({ prepare: ({ home }) => makeRepo(home, 'demo') })
  await addDemoFavorite(win)
  await typeInConsole(win, 'sleep 1\n')
  await expect(win.locator(activeTab)).toContainText('sleep 1')
  // Escrito por adelantado: zsh lo pondrá en la línea del prompt siguiente.
  await typeInConsole(win, 'echo previo')
  await expect(win.locator(activeTab)).toContainText('demo · zsh', { timeout: 5000 })
  await win.locator(favorites).first().click({ modifiers: ['Meta'] })
  await expect(win.locator(tabs)).toHaveCount(2)
  await closeApp(app)
})

test('clic abre una consola nueva aunque la activa esté libre', async () => {
  const { app, win } = await launchApp({ prepare: ({ home }) => makeRepo(home, 'demo') })
  await addDemoFavorite(win)
  await typeInConsole(win, 'cd ~\n')
  await expect(win.locator(activeTab)).toContainText('~ · zsh')
  await win.locator(favorites).first().click()
  await expect(win.locator(tabs)).toHaveCount(2)
  await expect(win.locator(activeTab)).toContainText('demo · zsh')
  await expect(win.locator(tabs).first()).toContainText('~ · zsh')
  await expect(win.getByText('Clic: abrir en una consola nueva · ⌘ clic: en esta consola')).toBeVisible()
  await closeApp(app)
})

test('«Abrir en esta consola» del menú de una favorita hace cd en la activa', async () => {
  const { app, win } = await launchApp({ prepare: ({ home }) => makeRepo(home, 'demo') })
  await addDemoFavorite(win)
  await typeInConsole(win, 'cd ~\n')
  await expect(win.locator(activeTab)).toContainText('~ · zsh')
  await win.locator(favorites).first().click({ button: 'right' })
  await win.getByRole('menuitem', { name: 'Abrir en esta consola' }).click()
  await expect(win.locator(activeTab)).toContainText('demo · zsh')
  await expect(win.locator(tabs)).toHaveCount(1)
  await closeApp(app)
})

test('una favorita que ya no existe se atenúa y ofrece quitarla', async () => {
  const { app, win } = await launchApp({
    prepare: ({ userData }) =>
      writeFileSync(
        join(userData, 'favorites.json'),
        JSON.stringify([{ path: '/tmp/termia-no-existe-xyz', name: null, color: null, addedAt: 1 }])
      )
  })
  const item = win.locator(favorites).first()
  await expect(item).toHaveAttribute('data-missing', 'true')
  await item.click()
  await win.getByRole('button', { name: 'Quitar' }).click()
  await expect(win.locator(favorites)).toHaveCount(0)
  await closeApp(app)
})

test('el color elegido para una favorita pinta las pestañas de ese proyecto', async () => {
  const { app, win } = await launchApp({ prepare: ({ home }) => makeRepo(home, 'demo') })
  await addDemoFavorite(win)
  const tabColor = win.locator(`${activeTab} [data-testid="tab-color"]`)
  const auto = await tabColor.evaluate((el) => getComputedStyle(el).backgroundColor)
  await win.locator(favorites).first().click({ button: 'right' })
  // Sin color elegido, el menú marca «automático», que va primero, como en el menú de la consola.
  await expect(win.getByRole('menuitemradio', { name: 'Color automático' })).toHaveAttribute('aria-checked', 'true')
  await expect(win.getByRole('menuitemradio').first()).toHaveAccessibleName('Color automático')
  await win.getByRole('menuitemradio', { name: 'Color rosa' }).click()
  await expect(win.locator(`${activeTab} [data-testid="tab-color"]`)).toHaveCSS('background-color', 'rgb(247, 143, 179)')
  // Y «automático» lo quita.
  await win.locator(favorites).first().click({ button: 'right' })
  await expect(win.getByRole('menuitemradio', { name: 'Color rosa' })).toHaveAttribute('aria-checked', 'true')
  await win.getByRole('menuitemradio', { name: 'Color automático' }).click()
  // Y vuelve el automático de antes (que puede ser rosa: depende de la ruta temporal).
  await expect(tabColor).toHaveCSS('background-color', auto)
  await closeApp(app)
})

test('el nombre de una favorita no pasa de 80 caracteres', async () => {
  const { app, win } = await launchApp({ prepare: ({ home }) => makeRepo(home, 'demo') })
  await addDemoFavorite(win)
  await win.locator(favorites).first().click({ button: 'right' })
  await win.getByRole('menuitem', { name: 'Renombrar' }).click()
  const input = win.getByRole('textbox', { name: 'Nombre de la ruta' })
  await input.fill('x'.repeat(100))
  expect((await input.inputValue()).length).toBe(80)
  await input.press('Enter')
  await expect(win.locator(favorites).first()).toContainText('x'.repeat(80))
  await closeApp(app)
})

test('Recientes muestra los proyectos visitados sin las favoritas', async () => {
  const { app, win } = await launchApp({
    prepare: ({ home }) => {
      makeRepo(home, 'demo')
      makeRepo(home, 'otro')
    }
  })
  await typeInConsole(win, 'cd ~/proyectos/otro\n')
  await expect(win.locator(activeTab)).toContainText('otro · zsh')
  await expect(win.locator(recents)).toContainText([/otro/])
  await addDemoFavorite(win)
  await expect(win.locator(recents).filter({ hasText: 'demo' })).toHaveCount(0)
  await expect(win.locator(recents).filter({ hasText: 'otro' })).toHaveCount(1)
  await closeApp(app)
})
