import { test, expect } from '@playwright/test'
import { clickMenu, closeApp, launchApp, typeInConsole } from './helpers'

test('el botón de la barra superior abre y cierra el panel, con sus dos pestañas', async () => {
  const { app, win } = await launchApp()
  try {
    const button = win.getByTestId('toggle-tools')
    const panel = win.getByTestId('tools-panel')
    await expect(button).toBeVisible()
    await expect(button).toHaveAttribute('aria-pressed', 'false')
    await expect(panel).toHaveCount(0)

    // Queda a la derecha del botón de la barra lateral.
    const side = (await win.getByTestId('toggle-sidebar').boundingBox())!
    const tools = (await button.boundingBox())!
    expect(tools.x).toBeGreaterThan(side.x + side.width - 1)

    await button.click()
    await expect(panel).toBeVisible()
    await expect(button).toHaveAttribute('aria-pressed', 'true')
    await expect(panel.getByRole('tab', { name: 'Explorador' })).toHaveAttribute('aria-selected', 'true')
    await expect(panel.getByRole('tab', { name: 'Búsqueda' })).toHaveAttribute('aria-selected', 'false')
    await panel.getByRole('tab', { name: 'Búsqueda' }).click()
    await expect(panel.getByRole('tab', { name: 'Búsqueda' })).toHaveAttribute('aria-selected', 'true')

    await win.getByTestId('tools-close').click()
    await expect(panel).toHaveCount(0)
    await expect(button).toHaveAttribute('aria-pressed', 'false')
  } finally {
    await closeApp(app)
  }
})

test('el atajo del menú abre el panel', async () => {
  const { app, win } = await launchApp()
  try {
    await clickMenu(app, 'toggle-tools-panel')
    await expect(win.getByTestId('tools-panel')).toBeVisible()
    await clickMenu(app, 'toggle-tools-panel')
    await expect(win.getByTestId('tools-panel')).toHaveCount(0)
  } finally {
    await closeApp(app)
  }
})

test('el borde del panel se arrastra para cambiar su ancho', async () => {
  const { app, win } = await launchApp()
  try {
    await win.getByTestId('toggle-tools').click()
    const panel = win.getByTestId('tools-panel')
    const handle = win.getByTestId('tools-resizer')
    const width = (): Promise<number> => panel.evaluate((el) => Math.round(el.getBoundingClientRect().width))
    await expect(handle).toBeVisible()
    expect(await width()).toBe(320)

    const box = (await handle.boundingBox())!
    const x = box.x + box.width / 2
    const y = box.y + box.height / 2
    await win.mouse.move(x, y)
    await win.mouse.down()
    await win.mouse.move(x + 40, y)
    await win.mouse.move(x + 80, y)
    await win.mouse.up()
    await expect.poll(width).toBe(400)
    await expect(handle).toHaveAttribute('aria-valuenow', '400')
  } finally {
    await closeApp(app)
  }
})

test('en una carpeta demasiado amplia avisa; dentro de un proyecto, no', async () => {
  const { app, win } = await launchApp()
  try {
    await win.getByTestId('toggle-tools').click()
    const panel = win.getByTestId('tools-panel')
    await expect(panel.getByText('Abre una consola dentro de una carpeta de proyecto.')).toBeVisible()

    await typeInConsole(win, 'mkdir proyecto-prueba && cd proyecto-prueba && git init -q\n')
    await expect(panel.getByText('Abre una consola dentro de una carpeta de proyecto.')).toHaveCount(0)
  } finally {
    await closeApp(app)
  }
})
