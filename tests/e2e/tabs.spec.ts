import { test, expect } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { colorForProject } from '../../src/shared/palette'
import { ACTIVE_ROWS, clickMenu, closeApp, launchApp, typeInConsole } from './helpers'

const tabs = '[data-testid="tab"]'
const activeTab = '[data-testid="tab"][data-active="true"]'

function makeRepo(home: string, name: string): string {
  const dir = join(home, 'proyectos', name)
  mkdirSync(dir, { recursive: true })
  execFileSync('git', ['init', '-q', dir])
  return dir
}

test('la pestaña muestra el proyecto y el comando en curso', async () => {
  const { app, win, home } = await launchApp()
  makeRepo(home, 'demo')
  await expect(win.locator(activeTab)).toContainText('~ · zsh')
  await typeInConsole(win, 'cd ~/proyectos/demo\n')
  await expect(win.locator(activeTab)).toContainText('demo · zsh')
  await typeInConsole(win, 'sleep 2\n')
  await expect(win.locator(activeTab)).toContainText('demo · sleep 2')
  await expect(win.locator(activeTab)).toContainText('demo · zsh', { timeout: 5000 })
  await closeApp(app)
})

test('una marca falsa impresa por un comando no cambia la pestaña', async () => {
  const { app, win } = await launchApp()
  await expect(win.locator(activeTab)).toContainText('~ · zsh')
  // El comando imprime una marca de "prompt" sin el nonce de la consola.
  await typeInConsole(win, "printf '\\e]133;A\\a'; sleep 3\n")
  await win.waitForTimeout(1000)
  await expect(win.locator(activeTab)).toContainText('printf')
  await expect(win.locator(activeTab)).not.toContainText('~ · zsh')
  await closeApp(app)
})

test('⌘T abre la consola nueva en la carpeta de la activa', async () => {
  const { app, win, home } = await launchApp()
  makeRepo(home, 'demo')
  await expect(win.locator(activeTab)).toContainText('zsh')
  await typeInConsole(win, 'cd ~/proyectos/demo\n')
  await expect(win.locator(activeTab)).toContainText('demo · zsh')
  await clickMenu(app, 'new-console')
  await expect(win.locator(tabs)).toHaveCount(2)
  await expect(win.locator(activeTab)).toContainText('demo · zsh')
  await closeApp(app)
})

test('cada pestaña lleva el color de su proyecto, y dos proyectos que el hash pinta igual no lo comparten', async () => {
  const { app, win, home } = await launchApp()
  const demo = makeRepo(home, 'demo')
  // Un segundo proyecto cuyo hash da el mismo color que demo: el caso de dos
  // proyectos sin relación pintados igual.
  let name = ''
  for (let i = 0; !name; i++) {
    if (colorForProject(join(home, 'proyectos', `otro${i}`), {}) === colorForProject(demo, {})) name = `otro${i}`
  }
  makeRepo(home, name)
  // Antes de escribir, la consola tiene que estar lista: si no, el cd se pierde.
  await expect(win.locator(activeTab)).toContainText('zsh')
  await typeInConsole(win, 'cd ~/proyectos/demo\n')
  await expect(win.locator(activeTab)).toContainText('demo · zsh')
  await clickMenu(app, 'new-console')
  await expect(win.locator(activeTab)).toContainText('demo · zsh')
  await clickMenu(app, 'new-console')
  await expect(win.locator(activeTab)).toContainText('demo · zsh')
  await typeInConsole(win, `cd ~/proyectos/${name}\n`)
  await expect(win.locator(activeTab)).toContainText(`${name} · zsh`)
  const colors = await win
    .locator('[data-testid="tab-color"]')
    .evaluateAll((els) => els.map((el) => getComputedStyle(el).backgroundColor))
  // Las consolas del mismo proyecto comparten color, y dos proyectos abiertos
  // nunca lo comparten (aunque el hash de sus rutas coincida).
  expect(colors).toHaveLength(3)
  expect(colors[1]).toBe(colors[0])
  expect(colors[2]).not.toBe(colors[0])
  await closeApp(app)
})

test('con muchas pestañas, se encogen para caber y la activa queda a la vista', async () => {
  const { app, win } = await launchApp()
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setSize(1100, 700))
  await expect(win.locator(activeTab)).toContainText('~ · zsh')
  for (let i = 2; i <= 6; i++) {
    await clickMenu(app, 'new-console')
    await expect(win.locator(tabs)).toHaveCount(i)
  }
  const strip = win.locator('nav.tabstrip')
  // Seis pestañas caben sin desplazar la tira.
  expect(await strip.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
  for (let i = 7; i <= 14; i++) {
    await clickMenu(app, 'new-console')
    await expect(win.locator(tabs)).toHaveCount(i)
  }
  // Con catorce ya no caben, pero la activa (la última) se ve entera.
  await win.waitForTimeout(300)
  const stripBox = await strip.boundingBox()
  const tabBox = await win.locator(activeTab).boundingBox()
  expect(stripBox && tabBox).toBeTruthy()
  expect(tabBox!.x).toBeGreaterThanOrEqual(stripBox!.x - 1)
  expect(tabBox!.x + tabBox!.width).toBeLessThanOrEqual(stripBox!.x + stripBox!.width + 1)
  await closeApp(app)
})

test('doble clic renombra y el nombre queda fijo', async () => {
  const { app, win } = await launchApp()
  await expect(win.locator(activeTab)).toContainText('~ · zsh')
  await win.locator(`${activeTab} .tab__label`).dblclick()
  const input = win.locator(`${activeTab} input`)
  await input.fill('servidor')
  await input.press('Enter')
  await expect(win.locator(activeTab)).toHaveText(/servidor/)
  await typeInConsole(win, 'cd /tmp\n')
  await expect(win.locator(ACTIVE_ROWS)).toContainText('cd /tmp')
  await win.waitForTimeout(500)
  await expect(win.locator(activeTab)).toHaveText(/servidor/)
  await closeApp(app)
})

test('cerrar con un comando en curso pide confirmación', async () => {
  const { app, win } = await launchApp()
  await expect(win.locator(activeTab)).toContainText('~ · zsh')
  await typeInConsole(win, 'sleep 30\n')
  await expect(win.locator(activeTab)).toContainText('sleep 30')
  await clickMenu(app, 'close-console')
  const dialog = win.getByRole('dialog')
  await expect(dialog).toContainText('Hay un comando en curso')
  await dialog.getByRole('button', { name: 'Cancelar' }).click()
  await expect(dialog).toBeHidden()
  await expect(win.locator(tabs)).toHaveCount(1)
  await typeInConsole(win, '\x03')
  await expect(win.locator(activeTab)).toContainText('~ · zsh')
  await closeApp(app)
})
