import { test, expect } from '@playwright/test'
import { makeTempKeychain, type TempKeychain } from '../support/keychain'
import { ACTIVE_ROWS, clickMenu, closeApp, launchApp, typeInConsole } from './helpers'

// Valor inventado, en un llavero temporal: la app nunca lee el llavero de sesión.
const VALOR = 'valor-e2e-91c2'
const TABS = '[data-testid="tab"]'
const ACTIVE_TAB = '[data-testid="tab"][data-active="true"]'
const KEY = '[data-testid="tab-secrets"]'
const UNLOAD = { name: 'Descargar de esta consola' }

let kc: TempKeychain

test.beforeEach(() => {
  kc = makeTempKeychain([{ name: 'demo', variable: 'DEMO_TOKEN', value: VALOR }])
})

test.afterEach(() => {
  kc.dispose()
})

test('la llave aparece al cargar un secreto, solo en esa consola, y Descargar lo quita', async () => {
  const { app, win } = await launchApp()
  try {
    await expect(win.locator(ACTIVE_TAB)).toContainText('zsh')
    await typeInConsole(win, `__termia_llavero='${kc.path}'\n`)
    await typeInConsole(win, 'termia-secreto cargar demo\n')
    await expect(win.locator(ACTIVE_ROWS)).toContainText('Cargué DEMO_TOKEN (demo) en esta consola.')
    await expect(win.locator(`${ACTIVE_TAB} ${KEY}`)).toHaveAttribute('title', 'Secretos cargados: DEMO_TOKEN (demo)')
    await expect(win.locator(ACTIVE_ROWS)).not.toContainText(VALOR)

    // Otra consola no tiene el secreto.
    await clickMenu(app, 'new-console')
    await expect(win.locator(TABS)).toHaveCount(2)
    await expect(win.locator(ACTIVE_TAB)).toContainText('zsh')
    await expect(win.locator(`${ACTIVE_TAB} ${KEY}`)).toHaveCount(0)

    // Descargar desde la llave de la primera.
    const first = win.locator(TABS).nth(0)
    await first.locator(KEY).click()
    await expect(win.getByTestId('secrets-menu')).toContainText('DEMO_TOKEN (demo)')
    await win.getByRole('button', UNLOAD).click()
    await expect(first.locator(KEY)).toHaveCount(0)
    // Lo que se escribe después va a la consola visible, no a la que se descargó.
    await win.keyboard.type('echo foco-en-la-visible\n')
    await expect(win.locator(ACTIVE_ROWS)).toContainText('foco-en-la-visible')

    await first.locator('.tab__label').click()
    await typeInConsole(win, 'echo "V=${DEMO_TOKEN:-vacío}"\n')
    await expect(win.locator(ACTIVE_ROWS)).toContainText('V=vacío')
  } finally {
    await closeApp(app)
  }
})

test('con un comando en curso, Descargar está deshabilitado y dice por qué', async () => {
  const { app, win } = await launchApp()
  try {
    await expect(win.locator(ACTIVE_TAB)).toContainText('zsh')
    await typeInConsole(win, `__termia_llavero='${kc.path}'\n`)
    await typeInConsole(win, 'termia-secreto cargar demo\n')
    await expect(win.locator(`${ACTIVE_TAB} ${KEY}`)).toHaveCount(1)
    await typeInConsole(win, 'sleep 30\n')
    await expect(win.locator(ACTIVE_TAB)).toContainText('sleep 30')
    await win.locator(`${ACTIVE_TAB} ${KEY}`).click()
    await expect(win.getByRole('button', UNLOAD)).toBeDisabled()
    await expect(win.getByTestId('secrets-menu')).toContainText('Termina lo que está corriendo o borra lo escrito')
    // Escape cierra el menú.
    await win.keyboard.press('Escape')
    await expect(win.getByTestId('secrets-menu')).toHaveCount(0)
  } finally {
    await closeApp(app)
  }
})

test('si los secretos se descargan desde la consola con el menú abierto, el menú no reaparece al cargar de nuevo', async () => {
  const { app, win } = await launchApp()
  try {
    await expect(win.locator(ACTIVE_TAB)).toContainText('zsh')
    await typeInConsole(win, `__termia_llavero='${kc.path}'\n`)
    await typeInConsole(win, 'termia-secreto cargar demo\n')
    await expect(win.locator(`${ACTIVE_TAB} ${KEY}`)).toHaveCount(1)
    await win.locator(`${ACTIVE_TAB} ${KEY}`).click()
    await expect(win.getByTestId('secrets-menu')).toHaveCount(1)
    // Se descarga con el comando, sin usar el botón del menú.
    await typeInConsole(win, 'termia-secreto descargar\n')
    await expect(win.locator(`${ACTIVE_TAB} ${KEY}`)).toHaveCount(0)
    await expect(win.getByTestId('secrets-menu')).toHaveCount(0)
    await typeInConsole(win, 'termia-secreto cargar demo\n')
    await expect(win.locator(`${ACTIVE_TAB} ${KEY}`)).toHaveCount(1)
    // La llave vuelve, pero el menú no: hay que abrirlo de nuevo.
    await expect(win.getByTestId('secrets-menu')).toHaveCount(0)
  } finally {
    await closeApp(app)
  }
})
