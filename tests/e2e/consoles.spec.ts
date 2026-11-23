import { test, expect } from '@playwright/test'
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ACTIVE_ROWS, clickMenu, closeApp, launchApp, typeInConsole } from './helpers'

const tabs = '[data-testid="tab"]'

test('una consola real responde', async () => {
  const { app, win } = await launchApp()
  await expect(win.locator(ACTIVE_ROWS)).toBeVisible()
  await typeInConsole(win, 'echo hola-$((40+2))\n')
  await expect(win.locator(ACTIVE_ROWS)).toContainText('hola-42')
  await closeApp(app)
})

test('las pruebas no usan la configuración de zsh de quien las corre', async () => {
  // Un ZDOTDIR en el entorno de quien corre las pruebas no debe colarse.
  const ajeno = mkdtempSync(join(tmpdir(), 'termia-zdotdir-ajeno-'))
  writeFileSync(join(ajeno, '.zshrc'), 'echo CONFIG-AJENA-CARGADA\n')
  const before = process.env.ZDOTDIR
  process.env.ZDOTDIR = ajeno
  try {
    const { app, win } = await launchApp()
    await expect(win.locator('[data-testid="tab"][data-active="true"]')).toContainText('~ · zsh')
    await typeInConsole(win, 'echo listo-$((2+3))\n')
    await expect(win.locator(ACTIVE_ROWS)).toContainText('listo-5')
    await expect(win.locator(ACTIVE_ROWS)).not.toContainText('CONFIG-AJENA-CARGADA')
    await closeApp(app)
  } finally {
    if (before === undefined) delete process.env.ZDOTDIR
    else process.env.ZDOTDIR = before
  }
})

test('⌘T abre otra pestaña y ⌘W la cierra', async () => {
  const { app, win } = await launchApp()
  await expect(win.locator(tabs)).toHaveCount(1)
  await clickMenu(app, 'new-console')
  await expect(win.locator(tabs)).toHaveCount(2)
  await clickMenu(app, 'close-console')
  await expect(win.locator(tabs)).toHaveCount(1)
  await closeApp(app)
})

test('⌘W es "Cerrar pestaña" y el menú suma Guardar, el panel de herramientas y la búsqueda', async () => {
  const { app, win } = await launchApp()
  await expect(win.locator(ACTIVE_ROWS)).toBeVisible()
  const items = await app.evaluate(({ Menu }) => {
    const menu = Menu.getApplicationMenu()
    const inMenu = (label: string) => menu?.items.find((i) => i.label === label)?.submenu?.items.map((i) => i.id) ?? []
    const describe = (id: string) => {
      const i = menu?.getMenuItemById(id)
      return [id, i?.label ?? null, i?.accelerator ?? null]
    }
    return {
      archivo: inMenu('Archivo'),
      ver: inMenu('Ver'),
      items: ['close-console', 'save', 'toggle-tools-panel', 'global-search'].map(describe)
    }
  })
  expect(items.archivo).toContain('save')
  expect(items.ver).toEqual(expect.arrayContaining(['toggle-tools-panel', 'global-search']))
  expect(items.items).toEqual([
    ['close-console', 'Cerrar pestaña', 'CmdOrCtrl+W'],
    ['save', 'Guardar', 'CmdOrCtrl+S'],
    ['toggle-tools-panel', 'Panel de herramientas', 'Alt+CmdOrCtrl+B'],
    ['global-search', 'Buscar en el proyecto', 'Shift+CmdOrCtrl+F']
  ])
  // Con una consola activa, Guardar no hace nada y la consola sigue respondiendo.
  await clickMenu(app, 'save')
  await typeInConsole(win, 'echo sigue-$((5+5))\n')
  await expect(win.locator(ACTIVE_ROWS)).toContainText('sigue-10')
  await expect(win.locator(tabs)).toHaveCount(1)
  await closeApp(app)
})

test('exit cierra la pestaña y la app sigue viva', async () => {
  const { app, win } = await launchApp()
  await clickMenu(app, 'new-console')
  await expect(win.locator(tabs)).toHaveCount(2)
  await expect(win.locator(ACTIVE_ROWS)).toBeVisible()
  await typeInConsole(win, 'exit\n')
  await expect(win.locator(tabs)).toHaveCount(1)
  await closeApp(app)
})

test('exit en la última pestaña deja TermIA abierta con una consola nueva en ~', async () => {
  const { app, win, home } = await launchApp()
  let closed = false
  app.on('close', () => (closed = true))
  await expect(win.locator(tabs).first()).toContainText('~ · zsh')
  await typeInConsole(win, `cd '${home}' && mkdir -p otra && cd otra\n`)
  await expect(win.locator(tabs).first()).toContainText('otra · zsh')
  // Pasado el margen que distingue una shell que sale apenas arranca.
  await win.waitForTimeout(2200)
  await typeInConsole(win, 'exit\n')
  await expect(win.locator(tabs)).toHaveCount(1)
  await expect(win.locator(tabs).first()).toContainText('~ · zsh')
  await typeInConsole(win, 'echo nueva-$((6+6))\n')
  await expect(win.locator(ACTIVE_ROWS)).toContainText('nueva-12')
  expect(closed).toBe(false)
  await closeApp(app)
})

test('la X de la última pestaña deja TermIA abierta con una consola nueva en ~', async () => {
  const { app, win } = await launchApp()
  let closed = false
  app.on('close', () => (closed = true))
  await expect(win.locator(tabs).first()).toContainText('~ · zsh')
  await typeInConsole(win, 'echo vieja-$((1+1))\n')
  await expect(win.locator(ACTIVE_ROWS)).toContainText('vieja-2')
  await win.locator(tabs).first().locator('.tab__close').click()
  await expect(win.locator(ACTIVE_ROWS)).not.toContainText('vieja-2')
  await expect(win.locator(tabs)).toHaveCount(1)
  await expect(win.locator(tabs).first()).toContainText('~ · zsh')
  await typeInConsole(win, 'echo nueva-$((6+6))\n')
  await expect(win.locator(ACTIVE_ROWS)).toContainText('nueva-12')
  expect(closed).toBe(false)
  await closeApp(app)
})

test('con dos pestañas, la X de una deja la otra y la app sigue viva', async () => {
  const { app, win } = await launchApp()
  let closed = false
  app.on('close', () => (closed = true))
  await expect(win.locator(ACTIVE_ROWS)).toBeVisible()
  await clickMenu(app, 'new-console')
  await expect(win.locator(tabs)).toHaveCount(2)
  await expect(win.locator(ACTIVE_ROWS)).toBeVisible()
  await typeInConsole(win, 'echo segunda-$((2+2))\n')
  await expect(win.locator(ACTIVE_ROWS)).toContainText('segunda-4')
  await win.locator(tabs).first().locator('.tab__close').click()
  await expect(win.locator(tabs)).toHaveCount(1)
  await expect(win.locator(ACTIVE_ROWS)).toContainText('segunda-4')
  expect(closed).toBe(false)
  await closeApp(app)
})

test('una shell que termina con error deja la pestaña con el aviso', async () => {
  const { app, win } = await launchApp()
  await expect(win.locator(ACTIVE_ROWS)).toBeVisible()
  await typeInConsole(win, 'exit 3\n')
  await expect(win.locator(ACTIVE_ROWS)).toContainText('terminó con código 3')
  await expect(win.locator(tabs)).toHaveCount(1)
  await expect(win.locator(tabs).first()).toContainText('terminó')
  await closeApp(app)
})

test('con la ventana oculta, la salida abundante no se frena', async () => {
  const { app, win, home } = await launchApp()
  await expect(win.locator(ACTIVE_ROWS)).toBeVisible()
  const marker = join(home, 'listo')
  // Primero se oculta y se espera, para que Chromium alcance a tratar la página
  // como de fondo. La salida empieza después.
  await typeInConsole(win, `sleep 3; seq 1 2000000; touch '${marker}'\n`)
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.hide())
  await expect.poll(() => existsSync(marker), { timeout: 20_000 }).toBe(true)
  await closeApp(app)
})

test('un enlace OSC 8 se abre en el navegador', async () => {
  const { app, win } = await launchApp()
  await expect(win.locator(ACTIVE_ROWS)).toBeVisible()
  await app.evaluate(({ shell }) => {
    const opened: string[] = []
    ;(globalThis as unknown as { __opened: string[] }).__opened = opened
    shell.openExternal = async (url: string) => {
      opened.push(url)
    }
  })
  await typeInConsole(win, "printf '\\e]8;;https://example.com/termia\\e\\\\enlace-termia\\e]8;;\\e\\\\\\n'\n")
  // La fila de salida es la que dice solo "enlace-termia" (la del comando también lo nombra).
  const row = win.locator(`${ACTIVE_ROWS} > div`).filter({ hasText: /^\s*enlace-termia\s*$/ })
  await expect(row).toHaveCount(1)
  // Las filas quedan debajo de las capas de xterm.js que reciben el mouse: se hace
  // clic en las coordenadas de la fila, como un usuario, no sobre el elemento.
  const box = await row.boundingBox()
  if (!box) throw new Error('la fila del enlace no tiene posición')
  await win.mouse.move(box.x + 12, box.y + box.height / 2)
  await win.mouse.click(box.x + 12, box.y + box.height / 2)
  await expect
    .poll(() => app.evaluate(() => (globalThis as unknown as { __opened: string[] }).__opened))
    .toEqual(['https://example.com/termia'])
  await closeApp(app)
})

test('el menú Editar tiene deshacer, rehacer, cortar, copiar, pegar y seleccionar todo', async () => {
  const { app } = await launchApp()
  const roles = await app.evaluate(({ Menu }) => {
    const edit = Menu.getApplicationMenu()?.items.find((i) => i.label === 'Editar')
    return edit?.submenu?.items.map((i) => i.role ?? i.type) ?? []
  })
  for (const role of ['undo', 'redo', 'cut', 'copy', 'paste', 'selectall']) {
    expect(roles.map((r) => String(r).toLowerCase())).toContain(role)
  }
  await closeApp(app)
})

test('yes no congela la ventana', async () => {
  const { app, win } = await launchApp()
  await expect(win.locator(ACTIVE_ROWS)).toBeVisible()
  await typeInConsole(win, 'yes\n')
  await win.waitForTimeout(1000)
  await win.keyboard.press('Control+c')
  await typeInConsole(win, 'echo listo-$((1+1))\n')
  await expect(win.locator(ACTIVE_ROWS)).toContainText('listo-2', { timeout: 5000 })
  await closeApp(app)
})

test('ocultar la barra lateral y achicar la ventana no rompe', async () => {
  const { app, win } = await launchApp()
  await expect(win.locator(ACTIVE_ROWS)).toBeVisible()
  await clickMenu(app, 'toggle-sidebar')
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setSize(720, 420))
  await typeInConsole(win, 'echo ok-$((3+4))\n')
  await expect(win.locator(ACTIVE_ROWS)).toContainText('ok-7')
  await closeApp(app)
})
