import { test, expect, type Page } from '@playwright/test'
import { ACTIVE_ROWS, clickMenu, closeApp, launchApp, typeInConsole } from './helpers'

// Las sugerencias en línea en TermIA: el texto tenue después del prompt, Tab
// para aceptarlo y el interruptor de Configuración. El texto tenue es el color
// 8 del tema (en el modo DOM de xterm.js, la clase xterm-fg-8).

const TENUE = `${ACTIVE_ROWS} .xterm-fg-8`
const ACTIVE_TAB = '[data-testid="tab"][data-kind="console"][data-active="true"]'
const CONSOLE_TABS = '[data-testid="tab"][data-kind="console"]'

// Cuántas veces se ve `texto` en la consola activa.
async function vecesEnPantalla(win: Page, texto: string): Promise<number> {
  return (await win.locator(ACTIVE_ROWS).innerText()).split(texto).length - 1
}

// Todo el texto tenue de la consola activa. El cursor de bloque parte en dos
// el texto tenue que tiene encima («c» + «d carpeta1»).
async function tenue(win: Page): Promise<string> {
  return (await win.locator(TENUE).allInnerTexts()).join('')
}

test('después de mkdir, Tab acepta cd y Enter lo corre', async () => {
  const { app, win } = await launchApp()
  try {
    await typeInConsole(win, 'mkdir carpeta1\n')
    await expect.poll(() => tenue(win)).toBe('cd carpeta1')
    await win.keyboard.press('Tab')
    await win.keyboard.press('Enter')
    await expect(win.locator(ACTIVE_TAB)).toContainText('carpeta1')
  } finally {
    await closeApp(app)
  }
})

test('Enter con el prompt vacío no deja el texto tenue en la pantalla', async () => {
  const { app, win } = await launchApp()
  try {
    await typeInConsole(win, 'mkdir otra\n')
    await expect.poll(() => tenue(win)).toBe('cd otra')
    const filas = (await win.locator(ACTIVE_ROWS).innerText()).split('\n').filter(Boolean).length
    await win.keyboard.press('Enter')
    // El prompt nuevo vuelve a ofrecer «cd otra»; el de arriba ya no lo muestra.
    await expect.poll(async () => (await win.locator(ACTIVE_ROWS).innerText()).split('\n').filter(Boolean).length).toBeGreaterThan(filas)
    await win.waitForTimeout(500)
    expect(await tenue(win)).toBe('cd otra')
    expect(await vecesEnPantalla(win, 'cd otra')).toBe(1)
  } finally {
    await closeApp(app)
  }
})

test('Ctrl-C con texto tenue no lo deja en la pantalla', async () => {
  const { app, win } = await launchApp()
  try {
    await typeInConsole(win, 'mkdir tres\n')
    await expect.poll(() => tenue(win)).toBe('cd tres')
    await typeInConsole(win, 'cd')
    await expect.poll(() => tenue(win)).toBe(' tres')
    await win.keyboard.press('Control+C')
    // El prompt nuevo vuelve a ofrecerlo; la línea cortada queda en «cd».
    await expect.poll(() => tenue(win)).toBe('cd tres')
    await win.waitForTimeout(500)
    expect(await vecesEnPantalla(win, 'cd tres')).toBe(1)
  } finally {
    await closeApp(app)
  }
})

test('el interruptor apaga las sugerencias en la consola ya abierta, y las vuelve a encender', async () => {
  const { app, win } = await launchApp()
  try {
    await expect(win.locator(CONSOLE_TABS)).toHaveCount(1)
    await clickMenu(app, 'settings')
    const interruptor = win.locator('[data-testid="setting"][data-key="inlineSuggestions"]').getByRole('switch')
    await interruptor.click()
    await expect(interruptor).toHaveAttribute('aria-checked', 'false')
    await win.locator(CONSOLE_TABS).first().locator('.tab__label').click()
    await typeInConsole(win, '\n')
    await typeInConsole(win, 'mkdir cuatro\n')
    await win.waitForTimeout(1500)
    expect(await vecesEnPantalla(win, 'cd cuatro')).toBe(0)

    // Encendido otra vez, desde el prompt siguiente vuelven.
    await clickMenu(app, 'settings')
    await interruptor.click()
    await expect(interruptor).toHaveAttribute('aria-checked', 'true')
    await win.locator(CONSOLE_TABS).first().locator('.tab__label').click()
    await typeInConsole(win, 'mkdir cinco\n')
    await expect.poll(() => tenue(win)).toBe('cd cinco')
  } finally {
    await closeApp(app)
  }
})
