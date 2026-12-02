import { test, expect } from '@playwright/test'
import { clickMenu, closeApp, launchApp, typeInConsole } from './helpers'

const buttons = '[data-testid="activity-bar"] button'
const rows = '[data-testid="view-consoles"] [data-testid="console-row"]'

test('todos los botones de la barra de actividad están habilitados', async () => {
  const { app, win } = await launchApp()
  const all = win.locator(buttons)
  // Las 6 vistas y, al pie, el engranaje de Configuración.
  await expect(all).toHaveCount(7)
  for (let i = 0; i < 7; i++) await expect(all.nth(i)).toBeEnabled()
  await expect(all.nth(6)).toHaveAttribute('aria-label', 'Configuración')
  await closeApp(app)
})

test('Sesiones lleva a Clawd y Sistema un ícono de servicios, del mismo color que los demás', async () => {
  const { app, win } = await launchApp()
  try {
    const sessions = win.getByRole('button', { name: 'Sesiones de Claude Code' })
    const system = win.getByRole('button', { name: 'Sistema' })
    await expect(sessions.locator('svg[data-icon="clawd"]')).toHaveCount(1)
    await expect(system.locator('svg[data-icon="servicios"]')).toHaveCount(1)
    // Historial está activa al arrancar: Sesiones y Puertos, inactivos, comparan su color.
    const color = (name: string): Promise<string> =>
      win.getByRole('button', { name }).locator('svg').evaluate((el) => getComputedStyle(el).color)
    expect(await color('Sesiones de Claude Code')).toBe(await color('Puertos'))
    const fill = await sessions.locator('svg path').evaluate((el) => getComputedStyle(el).fill)
    expect(fill).toBe(await color('Puertos'))
  } finally {
    await closeApp(app)
  }
})

test('el + de Consolas abre otra consola junto a la activa', async () => {
  const { app, win } = await launchApp()
  try {
    await expect(win.locator('[data-testid="tab"]')).toHaveCount(1)
    await win.getByRole('button', { name: 'Consolas', exact: true }).click()
    const add = win.getByTestId('consoles-new')
    await expect(add).toHaveAccessibleName('Nueva consola')
    await add.click()
    await expect(win.locator('[data-testid="tab"]')).toHaveCount(2)
    await expect(win.locator(rows)).toHaveCount(2)
    await expect(win.locator('[data-testid="tab"]').nth(1)).toHaveAttribute('data-active', 'true')
  } finally {
    await closeApp(app)
  }
})

test('la vista Consolas lista las consolas y activa la que se toca', async () => {
  const { app, win } = await launchApp()
  await expect(win.locator('[data-testid="tab"]')).toHaveCount(1)
  await win.getByRole('button', { name: 'Consolas', exact: true }).click()
  await expect(win.locator('[data-testid="view-consoles"]')).toBeVisible()
  await expect(win.locator(rows)).toHaveCount(1)

  await clickMenu(app, 'new-console')
  await expect(win.locator('[data-testid="tab"]')).toHaveCount(2)
  await expect(win.locator(rows)).toHaveCount(2)
  await expect(win.locator('[data-testid="tab"]').nth(1)).toHaveAttribute('data-active', 'true')

  await win.locator(rows).first().click()
  await expect(win.locator('[data-testid="tab"]').first()).toHaveAttribute('data-active', 'true')

  await win.getByRole('button', { name: 'Historial' }).click()
  await expect(win.locator('[data-testid="view-routes"]')).toBeVisible()
  await expect(win.locator('[data-testid="view-consoles"]')).toHaveCount(0)
  await closeApp(app)
})

test('cada consola lleva su ícono, de Claude o de terminal, y el nombre en letra más grande', async () => {
  const { app, win } = await launchApp()
  try {
    await expect(win.locator('[data-testid="tab"]')).toContainText('zsh')
    await win.getByRole('button', { name: 'Consolas', exact: true }).click()
    const icon = win.locator(`${rows} [data-testid="console-icon"]`)
    await expect(icon).toHaveAttribute('data-kind', 'shell')

    // Claude Code se simula con su estado por OSC 7501, como en claude.spec.
    const title = Buffer.from('Demo de íconos', 'utf8').toString('base64')
    await typeInConsole(win, `printf '\\e]7501;state=working:app=claude-code:title=${title}\\a'; sleep 30\n`)
    await expect(icon).toHaveAttribute('data-kind', 'claude')
    await expect(win.locator(`${rows} [data-testid="console-claude"]`)).toHaveAttribute('data-state', 'working')

    const size = await win.locator(`${rows} .console-row__name`).evaluate((el) => getComputedStyle(el).fontSize)
    expect(size).toBe('15px')
  } finally {
    await closeApp(app)
  }
})

test('el botón de la barra superior oculta y muestra la barra lateral', async () => {
  const { app, win } = await launchApp()
  try {
    const toggle = win.getByTestId('toggle-sidebar')
    await expect(win.getByTestId('sidebar')).toBeVisible()
    await expect(toggle).toHaveAttribute('aria-pressed', 'true')
    await expect(toggle).toHaveAccessibleName('Ocultar la barra lateral')

    await toggle.click()
    await expect(win.getByTestId('sidebar')).toHaveCount(0)
    await expect(toggle).toHaveAttribute('aria-pressed', 'false')
    await expect(toggle).toHaveAccessibleName('Mostrar la barra lateral')

    await toggle.click()
    await expect(win.getByTestId('sidebar')).toBeVisible()
  } finally {
    await closeApp(app)
  }
})

test('el borde de la barra lateral se arrastra para cambiar su ancho, que se recuerda', async () => {
  const { app, win } = await launchApp()
  try {
    const sidebar = win.getByTestId('sidebar')
    const handle = win.getByTestId('sidebar-resizer')
    const width = (): Promise<number> => sidebar.evaluate((el) => Math.round(el.getBoundingClientRect().width))
    await expect(handle).toBeVisible()
    expect(await width()).toBe(280)

    const drag = async (dx: number): Promise<void> => {
      const box = (await handle.boundingBox())!
      const x = box.x + box.width / 2
      const y = box.y + box.height / 2
      await win.mouse.move(x, y)
      await win.mouse.down()
      await win.mouse.move(x + dx / 2, y)
      await win.mouse.move(x + dx, y)
      await win.mouse.up()
    }

    await drag(120)
    await expect.poll(width).toBe(400)
    await expect(handle).toHaveAttribute('aria-valuenow', '400')

    // Hacia la izquierda no baja del mínimo.
    await drag(-600)
    await expect.poll(width).toBe(220)

    await drag(100)
    await expect.poll(width).toBe(320)
    // Se recuerda al recargar la ventana.
    await win.reload()
    await expect(win.getByTestId('sidebar')).toBeVisible()
    await expect.poll(width).toBe(320)

    // Con el teclado también se ajusta, y doble clic vuelve al ancho inicial.
    await handle.focus()
    await win.keyboard.press('ArrowRight')
    await expect.poll(width).toBe(336)
    await handle.dblclick()
    await expect.poll(width).toBe(280)
  } finally {
    await closeApp(app)
  }
})

test('las vistas se llaman Consolas e Historial', async () => {
  const { app, win } = await launchApp()
  try {
    await expect(win.getByRole('button', { name: 'Historial', exact: true })).toHaveAttribute('aria-pressed', 'true')
    await win.getByRole('button', { name: 'Consolas', exact: true }).click()
    await expect(win.locator('[data-testid="view-consoles"]').getByRole('heading', { name: 'CONSOLAS', exact: true })).toBeVisible()
    await expect(win.getByRole('button', { name: 'Rutas' })).toHaveCount(0)
    await expect(win.getByRole('button', { name: 'Consolas abiertas' })).toHaveCount(0)
  } finally {
    await closeApp(app)
  }
})

test('el título de Historial queda a la misma altura que el de Consolas, aunque no tenga botón', async () => {
  const { app, win } = await launchApp()
  try {
    const top = async (name: string): Promise<number> => (await win.getByRole('heading', { name, exact: true }).boundingBox())?.y ?? -1
    const historial = await top('HISTORIAL')
    await win.getByRole('button', { name: 'Consolas', exact: true }).click()
    expect(await top('CONSOLAS')).toBe(historial)
  } finally {
    await closeApp(app)
  }
})
