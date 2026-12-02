import { test, expect, type ElectronApplication, type Page } from '@playwright/test'
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { ACTIVE_ROWS, clickMenu, closeApp, launchApp, typeInConsole } from './helpers'

const ROW = '[data-testid="explorer-row"]'
const EDITOR_TABS = '[data-testid="tab"][data-kind="editor"]'
const CONSOLE_TABS = '[data-testid="tab"][data-kind="console"]'
const EDITOR = '[data-testid="editor"][data-active="true"]'
const LINES = `${EDITOR} .cm-line`
// El aviso de un cambio de fuera, sobre el editor.
const BANNER = `${EDITOR} [data-testid="editor-banner"]`

const A_TS = 'export const a = 1\nexport const b = 2\nexport const c = 3\n'
// BOM, CRLF y sin salto final: todo lo que el editor no muestra y debe devolver igual.
const CRLF = '\uFEFFuno\r\ndos\r\ntres'
// Un registro con una barra de progreso: los \r sueltos son parte de la línea, no saltos.
const PROGRESO = '10%\r20%\r100%\nlisto\n'

// Un proyecto temporal dentro de la carpeta personal de la prueba.
function makeProject(home: string, name = 'demo'): string {
  const dir = join(home, 'proyectos', name)
  mkdirSync(join(dir, 'src'), { recursive: true })
  writeFileSync(join(dir, 'src', 'a.ts'), A_TS)
  writeFileSync(join(dir, 'crlf.txt'), CRLF)
  writeFileSync(join(dir, 'progreso.log'), PROGRESO)
  writeFileSync(join(dir, 'script.sh'), 'echo hola\n')
  chmodSync(join(dir, 'script.sh'), 0o755)
  writeFileSync(join(dir, 'largo.ts'), Array.from({ length: 400 }, (_, i) => `const linea${i + 1} = ${i + 1}`).join('\n') + '\n')
  writeFileSync(join(dir, 'grande.txt'), 'x'.repeat(3 * 1024 * 1024))
  writeFileSync(join(dir, 'imagen.bin'), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0x00, 0x01, 0x02]))
  return dir
}

const row = (win: Page, rel: string) => win.locator(`${ROW}[data-rel="${rel}"]`)

// Entra al proyecto desde la consola activa y abre el panel en el Explorador.
async function openExplorer(win: Page, name = 'demo'): Promise<void> {
  await typeInConsole(win, `cd ~/proyectos/${name}\n`)
  await win.getByTestId('toggle-tools').click()
  await expect(row(win, '')).toContainText(name)
}

// Abre un archivo desde el árbol, desplegando sus carpetas.
async function openFile(win: Page, rel: string): Promise<void> {
  const parts = rel.split('/')
  for (let i = 1; i < parts.length; i++) {
    const dir = parts.slice(0, i).join('/')
    if ((await row(win, dir).getAttribute('aria-expanded')) !== 'true') await row(win, dir).click()
  }
  await row(win, rel).click()
  await expect(win.locator(EDITOR_TABS).filter({ hasText: parts.at(-1)! }).first()).toHaveAttribute('data-active', 'true')
}

// Pone el cursor al principio del archivo del editor activo.
async function focusEditorStart(win: Page): Promise<void> {
  await expect(win.locator(LINES).first()).toBeVisible()
  await win.locator(`${EDITOR} .cm-content`).click()
  await win.keyboard.press('Meta+ArrowUp')
}

const editorTab = (win: Page) => win.locator(EDITOR_TABS)

// Espera dos cuadros de la página: lo que la interfaz recibió antes ya está dibujado.
async function nextFrames(win: Page): Promise<void> {
  await win.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))))
}

// Pasa a la consola, corre un comando y espera a que termine; después vuelve
// al editor. La marca distingue cada comando de los anteriores en la pantalla.
async function runInConsole(win: Page, command: string, mark: string): Promise<void> {
  await win.locator(CONSOLE_TABS).locator('.tab__label').click()
  await typeInConsole(win, `${command}; echo ${mark}-$((1+1))\n`)
  await expect(win.locator(ACTIVE_ROWS)).toContainText(`${mark}-2`)
  await editorTab(win).locator('.tab__label').click()
}

// Lo que hace el ítem "Deshacer" del menú Editar: su rol nativo le pide
// deshacer al contenido que tiene el foco.
async function nativeUndo(app: ElectronApplication): Promise<void> {
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.webContents.undo())
}

test('abrir, escribir y guardar con ⌘S: la pestaña se marca sucia, la barra muestra el archivo y el cursor, y el disco queda con lo nuevo', async () => {
  const { app, win, home } = await launchApp()
  try {
    const dir = makeProject(home)
    await openExplorer(win)
    await openFile(win, 'src/a.ts')
    await expect(win.locator(LINES)).toHaveText(['export const a = 1', 'export const b = 2', 'export const c = 3'])
    await expect(editorTab(win)).toHaveAttribute('data-dirty', 'false')

    await focusEditorStart(win)
    await win.keyboard.type('const x = 1')
    await expect(editorTab(win)).toHaveAttribute('data-dirty', 'true')
    await expect(win.getByTestId('statusbar-file')).toHaveText('src/a.ts')
    await expect(win.getByTestId('statusbar-cursor')).toHaveText('Ln 1, Col 12')
    // Con un editor activo, la barra no muestra lo de la consola.
    await expect(win.getByTestId('statusbar-cwd')).toHaveCount(0)

    await clickMenu(app, 'save')
    await expect(editorTab(win)).toHaveAttribute('data-dirty', 'false')
    expect(readFileSync(join(dir, 'src', 'a.ts'), 'utf8')).toBe('const x = 1' + A_TS)
  } finally {
    await closeApp(app)
  }
})

test('guardar conserva el formato: sin cambios no se toca el archivo; con cambios quedan el BOM, CRLF, la falta de salto final y el modo 755', async () => {
  const { app, win, home } = await launchApp()
  try {
    const dir = makeProject(home)
    const crlf = join(dir, 'crlf.txt')
    const before = statSync(crlf).mtimeMs
    await openExplorer(win)
    await openFile(win, 'crlf.txt')
    await expect(win.locator(LINES)).toHaveText(['uno', 'dos', 'tres'])

    // ⌘S sin cambios no escribe nada.
    await clickMenu(app, 'save')
    await win.waitForTimeout(500)
    expect(readFileSync(crlf)).toEqual(Buffer.from(CRLF, 'utf8'))
    expect(statSync(crlf).mtimeMs).toBe(before)

    await focusEditorStart(win)
    await win.keyboard.type('x')
    await clickMenu(app, 'save')
    await expect(editorTab(win)).toHaveAttribute('data-dirty', 'false')
    expect(readFileSync(crlf)).toEqual(Buffer.from('\uFEFFxuno\r\ndos\r\ntres', 'utf8'))

    await openFile(win, 'script.sh')
    await focusEditorStart(win)
    await win.keyboard.type('# ')
    await clickMenu(app, 'save')
    await expect(win.locator(`${EDITOR_TABS}[data-active="true"]`)).toHaveAttribute('data-dirty', 'false')
    expect(readFileSync(join(dir, 'script.sh'), 'utf8')).toBe('# echo hola\n')
    expect(statSync(join(dir, 'script.sh')).mode & 0o777).toBe(0o755)
  } finally {
    await closeApp(app)
  }
})

test('un \\r suelto es parte de su línea: editar otra línea lo deja igual, byte a byte', async () => {
  const { app, win, home } = await launchApp()
  try {
    const dir = makeProject(home)
    await openExplorer(win)
    await openFile(win, 'progreso.log')
    // Dos líneas, como las cuenta ripgrep: solo \n separa.
    await expect(win.locator(LINES)).toHaveCount(2)
    await expect(win.locator(LINES).nth(1)).toHaveText('listo')

    await focusEditorStart(win)
    await win.keyboard.press('Meta+ArrowDown')
    await win.keyboard.type('!')
    await expect(win.getByTestId('statusbar-cursor')).toHaveText('Ln 2, Col 7')
    await clickMenu(app, 'save')
    await expect(editorTab(win)).toHaveAttribute('data-dirty', 'false')
    expect(readFileSync(join(dir, 'progreso.log'), 'utf8')).toBe('10%\r20%\r100%\nlisto!\n')
  } finally {
    await closeApp(app)
  }
})

test('pegar texto con CRLF en un archivo LF no deja \\r sueltos', async () => {
  const { app, win, home } = await launchApp()
  // El portapapeles es el del sistema: se deja como estaba.
  const before = await app.evaluate(({ clipboard }) => clipboard.readText())
  try {
    const dir = makeProject(home)
    await openExplorer(win)
    await openFile(win, 'src/a.ts')
    await focusEditorStart(win)
    await app.evaluate(({ clipboard }) => clipboard.writeText('uno\r\ndos\r\n'))
    // Lo que hace el ítem "Pegar" del menú Editar: su rol nativo le pide pegar al contenido con el foco.
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.webContents.paste())
    await expect(win.locator(LINES).nth(2)).toHaveText('export const a = 1')
    await clickMenu(app, 'save')
    await expect(editorTab(win)).toHaveAttribute('data-dirty', 'false')
    expect(readFileSync(join(dir, 'src', 'a.ts'), 'utf8')).toBe('uno\ndos\n' + A_TS)
  } finally {
    await app.evaluate(({ clipboard }, text) => clipboard.writeText(text), before).catch(() => {})
    await closeApp(app)
  }
})

test('arrastrar y soltar texto con CRLF en un archivo LF no deja \\r sueltos', async () => {
  const { app, win, home } = await launchApp()
  try {
    const dir = makeProject(home)
    await openExplorer(win)
    await openFile(win, 'src/a.ts')
    await expect(win.locator(LINES).first()).toBeVisible()
    // Un texto que llega arrastrado de otra app, soltado al principio de la primera línea.
    await win.locator(`${EDITOR} .cm-content`).evaluate((content) => {
      const line = content.querySelector('.cm-line')!.getBoundingClientRect()
      const data = new DataTransfer()
      data.setData('text/plain', 'uno\r\ndos\r\n')
      content.dispatchEvent(
        new DragEvent('drop', { dataTransfer: data, clientX: line.left + 1, clientY: line.top + line.height / 2, bubbles: true, cancelable: true })
      )
    })
    await expect(win.locator(LINES).nth(2)).toHaveText('export const a = 1')
    await clickMenu(app, 'save')
    await expect(editorTab(win)).toHaveAttribute('data-dirty', 'false')
    expect(readFileSync(join(dir, 'src', 'a.ts'), 'utf8')).toBe('uno\ndos\n' + A_TS)
  } finally {
    await closeApp(app)
  }
})

test('"Deshacer" del menú Editar deshace lo escrito en el editor', async () => {
  const { app, win, home } = await launchApp()
  try {
    makeProject(home)
    await openExplorer(win)
    await openFile(win, 'src/a.ts')
    await focusEditorStart(win)
    await win.keyboard.type('abc')
    await expect(win.locator(LINES).first()).toHaveText('abcexport const a = 1')
    await expect(editorTab(win)).toHaveAttribute('data-dirty', 'true')

    await nativeUndo(app)
    await expect(win.locator(LINES).first()).toHaveText('export const a = 1')
    // Volver al texto del disco deja la pestaña limpia.
    await expect(editorTab(win)).toHaveAttribute('data-dirty', 'false')
  } finally {
    await closeApp(app)
  }
})

test('pasar a la consola y volver conserva el cursor, lo escrito sin guardar y el desplazamiento', async () => {
  const { app, win, home } = await launchApp()
  try {
    makeProject(home)
    await openExplorer(win)
    await openFile(win, 'src/a.ts')
    await focusEditorStart(win)
    await win.keyboard.press('ArrowDown')
    await win.keyboard.press('ArrowDown')
    await win.keyboard.type('X')
    await expect(win.getByTestId('statusbar-cursor')).toHaveText('Ln 3, Col 2')

    await win.locator(CONSOLE_TABS).locator('.tab__label').click()
    await expect(win.locator('[data-testid="terminal"][data-active="true"]')).toHaveCount(1)
    await expect(win.locator(EDITOR)).toHaveCount(0)
    await expect(win.getByTestId('statusbar-cursor')).toHaveCount(0)

    await editorTab(win).locator('.tab__label').click()
    await expect(win.getByTestId('statusbar-cursor')).toHaveText('Ln 3, Col 2')
    await expect(win.locator(LINES).nth(2)).toHaveText('Xexport const c = 3')
    await expect(editorTab(win)).toHaveAttribute('data-dirty', 'true')
    // Activar la pestaña le devuelve el foco al editor, en el mismo lugar.
    await expect(win.locator(`${EDITOR} .cm-content`)).toBeFocused()
    await win.keyboard.type('Y')
    await expect(win.locator(LINES).nth(2)).toHaveText('XYexport const c = 3')

    // El desplazamiento de un archivo largo también se conserva.
    await openFile(win, 'largo.ts')
    await expect(win.locator(LINES).first()).toBeVisible()
    const scroller = win.locator(`${EDITOR} .cm-scroller`)
    // Se baja hasta que la línea 200 queda arriba de todo.
    await scroller.evaluate((el) => {
      const height = el.querySelector('.cm-line')?.getBoundingClientRect().height ?? 0
      el.scrollTop = 199 * height
    })
    const linea200 = win.locator(`${EDITOR} .cm-line`, { hasText: /^const linea200 = 200$/ })
    await expect(linea200).toBeInViewport()
    const top = await scroller.evaluate((el) => el.scrollTop)
    expect(top).toBeGreaterThan(1000)
    await win.locator(CONSOLE_TABS).locator('.tab__label').click()
    await win.locator(EDITOR_TABS, { hasText: 'largo.ts' }).locator('.tab__label').click()
    await expect
      .poll(() => win.locator(`${EDITOR} .cm-scroller`).evaluate((el, before) => Math.abs(el.scrollTop - before) <= 2, top))
      .toBe(true)
    // Y se dibujan las líneas de esa zona, no solo el número del desplazamiento:
    // la línea 200 está en la página y a la vista dentro del editor.
    await expect(linea200).toHaveCount(1)
    await expect(linea200).toBeInViewport()
  } finally {
    await closeApp(app)
  }
})

test('⌘W sobre un editor sucio pide confirmación: Cancelar lo deja abierto, Guardar guarda y cierra, No guardar cierra sin guardar; las consolas no se tocan', async () => {
  const { app, win, home } = await launchApp()
  try {
    const dir = makeProject(home)
    const file = join(dir, 'src', 'a.ts')
    await openExplorer(win)
    await openFile(win, 'src/a.ts')
    await focusEditorStart(win)
    await win.keyboard.type('uno ')

    await clickMenu(app, 'close-console')
    const dialog = win.getByRole('dialog')
    await expect(dialog).toContainText('a.ts')
    await expect(dialog.getByRole('button')).toHaveText(['Cancelar', 'No guardar', 'Guardar'])
    await dialog.getByRole('button', { name: 'Cancelar', exact: true }).click()
    await expect(dialog).toHaveCount(0)
    await expect(editorTab(win)).toHaveCount(1)
    await expect(editorTab(win)).toHaveAttribute('data-dirty', 'true')
    await expect(win.locator(CONSOLE_TABS)).toHaveCount(1)
    expect(readFileSync(file, 'utf8')).toBe(A_TS)

    await clickMenu(app, 'close-console')
    await dialog.getByRole('button', { name: 'Guardar', exact: true }).click()
    await expect(editorTab(win)).toHaveCount(0)
    expect(readFileSync(file, 'utf8')).toBe('uno ' + A_TS)
    await expect(win.locator(CONSOLE_TABS)).toHaveCount(1)
    await expect(win.locator(CONSOLE_TABS)).toHaveAttribute('data-active', 'true')

    await openFile(win, 'src/a.ts')
    await focusEditorStart(win)
    await win.keyboard.type('dos ')
    await clickMenu(app, 'close-console')
    await dialog.getByRole('button', { name: 'No guardar', exact: true }).click()
    await expect(editorTab(win)).toHaveCount(0)
    expect(readFileSync(file, 'utf8')).toBe('uno ' + A_TS)

    // Un editor sin cambios se cierra sin preguntar.
    await openFile(win, 'src/a.ts')
    await expect(win.locator(LINES).first()).toBeVisible()
    await clickMenu(app, 'close-console')
    await expect(editorTab(win)).toHaveCount(0)
    await expect(dialog).toHaveCount(0)
    await expect(win.locator(CONSOLE_TABS)).toHaveCount(1)
    await typeInConsole(win, 'echo sigue-$((2+3))\n')
    await expect(win.locator(ACTIVE_ROWS)).toContainText('sigue-5')
  } finally {
    await closeApp(app)
  }
})

test('Guardar en la confirmación de cierre: mientras guarda, ningún botón responde; si falla, el editor queda abierto con el aviso y el foco', async () => {
  const { app, win, home } = await launchApp()
  const dir = makeProject(home)
  const src = join(dir, 'src')
  try {
    await openExplorer(win)
    await openFile(win, 'src/a.ts')
    await focusEditorStart(win)
    await win.keyboard.type('mio ')
    // La carpeta queda de solo lectura: guardar va a fallar.
    chmodSync(src, 0o555)

    await clickMenu(app, 'close-console')
    const dialog = win.getByRole('dialog')
    await expect(dialog.getByRole('button')).toHaveText(['Cancelar', 'No guardar', 'Guardar'])
    // Se anota cuántos botones llegan a estar deshabilitados a la vez, aunque el
    // guardado dure muy poco: un segundo clic o «No guardar» no deben hacer nada.
    await dialog.evaluate((el) => {
      const g = window as unknown as { __maxDisabled: number }
      g.__maxDisabled = 0
      new MutationObserver(() => {
        g.__maxDisabled = Math.max(g.__maxDisabled, el.querySelectorAll('button:disabled').length)
      }).observe(el, { subtree: true, attributes: true, attributeFilter: ['disabled'] })
    })
    await dialog.getByRole('button', { name: 'Guardar', exact: true }).click()
    await expect(dialog).toHaveCount(0)
    expect(await win.evaluate(() => (window as unknown as { __maxDisabled: number }).__maxDisabled)).toBe(3)

    // El guardado falló: el editor sigue abierto, con lo escrito, el aviso y el foco.
    await expect(win.locator(`${EDITOR} [data-testid="editor-notice"]`)).toContainText('No se pudo guardar el archivo.')
    await expect(editorTab(win)).toHaveCount(1)
    await expect(editorTab(win)).toHaveAttribute('data-dirty', 'true')
    await expect(win.locator(`${EDITOR} .cm-content`)).toBeFocused()
    expect(readFileSync(join(src, 'a.ts'), 'utf8')).toBe(A_TS)
  } finally {
    chmodSync(src, 0o755)
    await closeApp(app)
  }
})

test('si guardar falla (carpeta de solo lectura o que desapareció), el aviso lo dice en español, nada se pierde y no hay errores sin manejar', async () => {
  const { app, win, home } = await launchApp()
  const dir = makeProject(home)
  const src = join(dir, 'src')
  const errors: string[] = []
  win.on('pageerror', (e) => errors.push(e.message))
  win.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  try {
    await openExplorer(win)
    await openFile(win, 'src/a.ts')
    await focusEditorStart(win)
    await win.keyboard.type('mio ')

    // La carpeta queda de solo lectura: no se puede escribir el temporal.
    chmodSync(src, 0o555)
    await clickMenu(app, 'save')
    const notice = win.locator(`${EDITOR} [data-testid="editor-notice"]`)
    await expect(notice).toContainText('No se pudo guardar el archivo.')
    await expect(notice).toHaveAttribute('role', 'alert')
    await expect(editorTab(win)).toHaveAttribute('data-dirty', 'true')
    expect(readFileSync(join(src, 'a.ts'), 'utf8')).toBe(A_TS)
    await notice.getByRole('button', { name: 'Cerrar el aviso' }).click()
    await expect(notice).toHaveCount(0)

    // La carpeta desaparece: primero el aviso del archivo borrado, y ⌘S no puede volver a crearlo.
    chmodSync(src, 0o755)
    rmSync(src, { recursive: true, force: true })
    await expect(win.locator(BANNER)).toContainText('El archivo ya no existe.')
    await clickMenu(app, 'save')
    await expect(notice).toContainText('No se guardó: la carpeta de este archivo ya no existe o TermIA ya no tiene acceso a ella.')
    await expect(editorTab(win)).toHaveAttribute('data-dirty', 'true')
    await expect(win.locator(LINES).first()).toHaveText('mio export const a = 1')
    expect(existsSync(src)).toBe(false)
    expect(errors).toEqual([])
  } finally {
    if (existsSync(src)) chmodSync(src, 0o755)
    await closeApp(app)
  }
})

test('un archivo de más de 2 MB o binario no se edita: la pestaña dice por qué y ofrece Mostrar en Finder', async () => {
  const { app, win, home } = await launchApp()
  try {
    const dir = makeProject(home)
    await app.evaluate(({ shell }) => {
      const revealed: string[] = []
      ;(globalThis as unknown as { __revealed: string[] }).__revealed = revealed
      shell.showItemInFolder = (p: string) => {
        revealed.push(p)
      }
    })
    await openExplorer(win)
    await openFile(win, 'grande.txt')
    const editor = win.locator(EDITOR)
    await expect(editor).toContainText('Este archivo pesa más de 2 MB y no se edita en TermIA.')
    await expect(editor.locator('.cm-editor')).toHaveCount(0)
    await editor.getByRole('button', { name: 'Mostrar en Finder' }).click()
    await expect
      .poll(() => app.evaluate(() => (globalThis as unknown as { __revealed: string[] }).__revealed))
      .toEqual([join(dir, 'grande.txt')])

    await openFile(win, 'imagen.bin')
    await expect(win.locator(EDITOR)).toContainText('Este archivo es binario o no es texto UTF-8, y no se edita en TermIA.')
    await expect(win.locator(EDITOR).getByRole('button', { name: 'Mostrar en Finder' })).toBeVisible()
    // ⌘S sobre un archivo que no se edita no escribe nada.
    const bin = join(dir, 'imagen.bin')
    const bytes = readFileSync(bin)
    const mtime = statSync(bin).mtimeMs
    await clickMenu(app, 'save')
    await win.waitForTimeout(500)
    expect(readFileSync(bin)).toEqual(bytes)
    expect(statSync(bin).mtimeMs).toBe(mtime)
    await expect(win.locator(`${EDITOR_TABS}[data-active="true"]`)).toHaveAttribute('data-dirty', 'false')
  } finally {
    await closeApp(app)
  }
})

test('⌘F busca dentro del editor, pero con la consola activa no abre nada y lo escrito llega a la consola', async () => {
  const { app, win, home } = await launchApp()
  try {
    makeProject(home)
    await openExplorer(win)
    await openFile(win, 'src/a.ts')
    await focusEditorStart(win)
    await win.keyboard.press('Meta+f')
    const search = win.locator(`${EDITOR} .cm-search`)
    await expect(search).toBeVisible()
    await expect(search.getByPlaceholder('Buscar', { exact: true })).toBeFocused()
    await win.keyboard.press('Escape')
    await expect(search).toHaveCount(0)

    await win.locator(CONSOLE_TABS).locator('.tab__label').click()
    await expect(win.locator('[data-testid="terminal"][data-active="true"] .xterm-helper-textarea')).toBeFocused()
    await win.keyboard.press('Meta+f')
    await expect(win.locator('.cm-search')).toHaveCount(0)
    await win.keyboard.type('echo llega-$((20+1))\n')
    await expect(win.locator(ACTIVE_ROWS)).toContainText('llega-21')

    await editorTab(win).locator('.tab__label').click()
    await expect(win.locator(LINES)).toHaveText(['export const a = 1', 'export const b = 2', 'export const c = 3'])
    await expect(editorTab(win)).toHaveAttribute('data-dirty', 'false')
  } finally {
    await closeApp(app)
  }
})

test('si el editor no se puede cargar, la pestaña lo dice y las consolas siguen funcionando', async () => {
  const { app, win, home } = await launchApp()
  try {
    makeProject(home)
    // El módulo del editor, que se carga al abrir el primer archivo, no llega
    // (como si faltara en la app). El resto de los archivos se sirven igual.
    await app.evaluate(({ protocol, net }) => {
      protocol.handle('file', (request) =>
        /\/assets\/EditorView-[^/]*\.js$/.test(new URL(request.url).pathname)
          ? new Response('', { status: 404 })
          : net.fetch(request, { bypassCustomProtocolHandlers: true })
      )
    })
    await openExplorer(win)
    await openFile(win, 'src/a.ts')
    await expect(win.locator(EDITOR)).toContainText('No se pudo cargar el editor.')

    // La ventana no queda en blanco: la consola sigue andando.
    await win.locator(CONSOLE_TABS).locator('.tab__label').click()
    await typeInConsole(win, 'echo sigue-$((4+4))\n')
    await expect(win.locator(ACTIVE_ROWS)).toContainText('sigue-8')
    // Otro archivo también lo dice, en su pestaña, y las pestañas se cierran.
    await openFile(win, 'crlf.txt')
    await expect(win.locator(EDITOR)).toContainText('No se pudo cargar el editor.')
    await clickMenu(app, 'close-console')
    await clickMenu(app, 'close-console')
    await expect(editorTab(win)).toHaveCount(0)
    await expect(win.locator(CONSOLE_TABS)).toHaveAttribute('data-active', 'true')
  } finally {
    await closeApp(app)
  }
})

test('con un editor activo, Explicar y Limpiar no hacen nada; con la consola activa vuelven a funcionar', async () => {
  const { app, win, home } = await launchApp({ env: { TERMIA_CLAUDE_BIN: resolve(__dirname, 'fixtures/fake-claude.sh') } })
  try {
    makeProject(home)
    await openExplorer(win)
    await typeInConsole(win, 'echo marca-limpiar; false\n')
    await expect(win.getByTestId('statusbar-explain')).toBeVisible()
    await openFile(win, 'src/a.ts')
    await expect(win.locator(LINES).first()).toBeVisible()
    await expect(win.getByTestId('statusbar-explain')).toHaveCount(0)

    await clickMenu(app, 'explain-error')
    await clickMenu(app, 'clear')
    await win.waitForTimeout(500)
    await expect(win.getByTestId('explain-panel')).toHaveCount(0)
    await expect(win.locator(LINES)).toHaveText(['export const a = 1', 'export const b = 2', 'export const c = 3'])

    await win.locator(CONSOLE_TABS).locator('.tab__label').click()
    await expect(win.locator(ACTIVE_ROWS)).toContainText('marca-limpiar')
    await clickMenu(app, 'clear')
    await expect(win.locator(ACTIVE_ROWS)).not.toContainText('marca-limpiar')
    await clickMenu(app, 'explain-error')
    await expect(win.getByTestId('explain-panel')).toContainText('EXPLICACIÓN FALSA')
  } finally {
    await closeApp(app)
  }
})

test('un editor sigue guardando aunque se cierre la consola de su proyecto', async () => {
  const { app, win, home } = await launchApp()
  try {
    const dir = makeProject(home)
    await clickMenu(app, 'new-console')
    await expect(win.locator(CONSOLE_TABS)).toHaveCount(2)
    await openExplorer(win)
    await openFile(win, 'src/a.ts')
    await expect(win.locator(LINES).first()).toBeVisible()

    // Se cierra la segunda consola, la del proyecto, y se vuelve a la primera, en ~.
    await win.locator(CONSOLE_TABS).nth(1).locator('.tab__label').click()
    await clickMenu(app, 'close-console')
    await expect(win.locator(CONSOLE_TABS)).toHaveCount(1)
    await win.locator(CONSOLE_TABS).locator('.tab__label').click()
    await typeInConsole(win, 'pwd\n')
    await expect(win.locator(ACTIVE_ROWS)).toContainText(home)
    // Pasa el tiempo en que el proceso principal recuerda las carpetas de las shells.
    await win.waitForTimeout(2500)

    await editorTab(win).locator('.tab__label').click()
    await focusEditorStart(win)
    await win.keyboard.type('huerfano ')
    await clickMenu(app, 'save')
    await expect(editorTab(win)).toHaveAttribute('data-dirty', 'false')
    expect(readFileSync(join(dir, 'src', 'a.ts'), 'utf8')).toBe('huerfano ' + A_TS)
  } finally {
    await closeApp(app)
  }
})

test('una pestaña limpia se recarga sola con un cambio de fuera, en menos de 1 s y con el cursor en su línea', async () => {
  const { app, win, home } = await launchApp()
  try {
    const dir = makeProject(home)
    const file = join(dir, 'src', 'a.ts')
    await openExplorer(win)
    await openFile(win, 'src/a.ts')
    await focusEditorStart(win)
    await win.keyboard.press('ArrowDown')
    await win.keyboard.press('End')
    await expect(win.getByTestId('statusbar-cursor')).toHaveText('Ln 2, Col 19')

    // La consola agrega una línea al archivo un momento después, con el editor a la vista.
    await win.locator(CONSOLE_TABS).locator('.tab__label').click()
    await typeInConsole(win, '(sleep 1; echo nuevo >> src/a.ts) &\n')
    await editorTab(win).locator('.tab__label').click()
    await expect(win.locator(LINES).first()).toBeVisible()
    await expect.poll(() => readFileSync(file, 'utf8'), { timeout: 5000, intervals: [20] }).toContain('nuevo')

    await expect(win.locator(LINES)).toHaveText(['export const a = 1', 'export const b = 2', 'export const c = 3', 'nuevo'], {
      timeout: 1000
    })
    await expect(win.getByTestId('statusbar-cursor')).toHaveText('Ln 2, Col 19')
    await expect(editorTab(win)).toHaveAttribute('data-dirty', 'false')
    await expect(win.locator(BANNER)).toHaveCount(0)
  } finally {
    await closeApp(app)
  }
})

test('con cambios sin guardar, un cambio de fuera muestra el aviso: Mantener el mío y ⌘S guarda lo del editor; Recargar trae lo del disco y limpia la pestaña', async () => {
  const { app, win, home } = await launchApp()
  try {
    const dir = makeProject(home)
    const file = join(dir, 'src', 'a.ts')
    await openExplorer(win)
    await openFile(win, 'src/a.ts')
    await focusEditorStart(win)
    await win.keyboard.type('mio ')
    await expect(editorTab(win)).toHaveAttribute('data-dirty', 'true')

    await runInConsole(win, 'echo nuevo >> src/a.ts', 'aviso')
    const banner = win.locator(BANNER)
    await expect(banner).toContainText('Este archivo cambió en el disco.')
    await expect(banner).toHaveAttribute('role', 'alert')
    await expect(banner.getByRole('button')).toHaveText(['Recargar', 'Mantener el mío'])
    // Lo escrito sigue en el editor: no se recargó encima.
    await expect(win.locator(LINES)).toHaveText(['mio export const a = 1', 'export const b = 2', 'export const c = 3'])

    await banner.getByRole('button', { name: 'Mantener el mío' }).click()
    await expect(banner).toHaveCount(0)
    await expect(editorTab(win)).toHaveAttribute('data-dirty', 'true')
    await clickMenu(app, 'save')
    await expect(editorTab(win)).toHaveAttribute('data-dirty', 'false')
    expect(readFileSync(file, 'utf8')).toBe('mio ' + A_TS)

    // Otra vez, ahora con Recargar: lo escrito se descarta.
    await focusEditorStart(win)
    await win.keyboard.type('descartado ')
    await runInConsole(win, 'echo otra >> src/a.ts', 'recargar')
    await expect(banner).toContainText('Este archivo cambió en el disco.')
    await banner.getByRole('button', { name: 'Recargar' }).click()
    await expect(banner).toHaveCount(0)
    await expect(win.locator(LINES)).toHaveText(['mio export const a = 1', 'export const b = 2', 'export const c = 3', 'otra'])
    await expect(editorTab(win)).toHaveAttribute('data-dirty', 'false')
    expect(readFileSync(file, 'utf8')).toBe('mio ' + A_TS + 'otra\n')
  } finally {
    await closeApp(app)
  }
})

test('«Mantener el mío» con la pestaña ya limpia: ⌘S igual escribe la versión del editor encima del cambio de fuera', async () => {
  const { app, win, home } = await launchApp()
  try {
    const dir = makeProject(home)
    const file = join(dir, 'src', 'a.ts')
    await openExplorer(win)
    await openFile(win, 'src/a.ts')
    await focusEditorStart(win)
    await win.keyboard.type('mio ')
    await runInConsole(win, 'echo nuevo >> src/a.ts', 'limpia')
    const banner = win.locator(BANNER)
    await expect(banner).toContainText('Este archivo cambió en el disco.')

    // ⌘Z deja el texto como se leyó: la pestaña queda limpia y el aviso sigue.
    await expect(win.locator(`${EDITOR} .cm-content`)).toBeFocused()
    await win.keyboard.press('Meta+z')
    await expect(win.locator(LINES)).toHaveText(['export const a = 1', 'export const b = 2', 'export const c = 3'])
    await expect(editorTab(win)).toHaveAttribute('data-dirty', 'false')
    await expect(banner).toContainText('Este archivo cambió en el disco.')

    await banner.getByRole('button', { name: 'Mantener el mío' }).click()
    await expect(banner).toHaveCount(0)
    await clickMenu(app, 'save')
    await expect.poll(() => readFileSync(file, 'utf8')).toBe(A_TS)
    await expect(editorTab(win)).toHaveAttribute('data-dirty', 'false')
  } finally {
    await closeApp(app)
  }
})

test('si el archivo cambió justo antes de ⌘S, sin que llegue el aviso, guardar no pisa y muestra el aviso', async () => {
  const { app, win, home } = await launchApp()
  try {
    const dir = makeProject(home)
    const file = join(dir, 'src', 'a.ts')
    await openExplorer(win)
    await openFile(win, 'src/a.ts')
    await focusEditorStart(win)
    await win.keyboard.type('mio ')
    await expect(editorTab(win)).toHaveAttribute('data-dirty', 'true')

    // Los avisos de la vigilancia se retienen hasta soltarlos: así es seguro que
    // ⌘S llega antes que el aviso del cambio.
    await app.evaluate(({ BrowserWindow }) => {
      const wc = BrowserWindow.getAllWindows()[0]!.webContents
      const send = wc.send.bind(wc)
      const held: unknown[][] = []
      wc.send = (channel: string, ...args: unknown[]) => {
        if (channel === 'files:changed') held.push(args)
        else send(channel, ...args)
      }
      const g = globalThis as unknown as { __heldFiles: () => number; __releaseFiles: () => void }
      g.__heldFiles = () => held.length
      g.__releaseFiles = () => {
        wc.send = send
        for (const args of held) send('files:changed', ...args)
      }
    })
    // Otro programa reescribe el archivo y enseguida llega ⌘S.
    await win.evaluate(
      async ([root, rel]) => {
        const r = await window.termia.files.read(root, rel)
        if (r.status !== 'ok') throw new Error(`no se leyó: ${r.status}`)
        const w = await window.termia.files.write(root, rel, 'de fuera\n', r.hash)
        if (w.status !== 'saved') throw new Error(`no se escribió: ${w.status}`)
      },
      [dir, 'src/a.ts'] as const
    )
    await clickMenu(app, 'save')
    const banner = win.locator(BANNER)
    await expect(banner).toContainText('Este archivo cambió en el disco.')
    await expect(banner.getByRole('button')).toHaveText(['Recargar', 'Mantener el mío'])
    await expect(editorTab(win)).toHaveAttribute('data-dirty', 'true')
    expect(readFileSync(file, 'utf8')).toBe('de fuera\n')

    // Llega, tarde, el aviso de la vigilancia: el aviso sigue igual. La señal de
    // que llegó: la página también cuenta los avisos, después del editor, que se
    // suscribió antes y los atiende sin esperar nada.
    await expect.poll(() => app.evaluate(() => (globalThis as unknown as { __heldFiles: () => number }).__heldFiles())).toBeGreaterThan(0)
    const held = await app.evaluate(() => (globalThis as unknown as { __heldFiles: () => number }).__heldFiles())
    await win.evaluate(() => {
      const g = window as unknown as { __changes: number }
      g.__changes = 0
      window.termia.files.onChange(() => g.__changes++)
    })
    await app.evaluate(() => (globalThis as unknown as { __releaseFiles: () => void }).__releaseFiles())
    await expect.poll(() => win.evaluate(() => (window as unknown as { __changes: number }).__changes)).toBeGreaterThanOrEqual(held)
    await nextFrames(win)
    await expect(banner).toContainText('Este archivo cambió en el disco.')
    await expect(win.locator(LINES).first()).toHaveText('mio export const a = 1')

    // Mientras el aviso siga sin resolver, otro ⌘S tampoco pisa. La señal de que
    // el guardado terminó: el editor cuenta los guardados terminados.
    const saves = Number(await win.locator(EDITOR).getAttribute('data-saves'))
    await clickMenu(app, 'save')
    await expect(win.locator(EDITOR)).toHaveAttribute('data-saves', String(saves + 1))
    expect(readFileSync(file, 'utf8')).toBe('de fuera\n')
    await expect(banner).toContainText('Este archivo cambió en el disco.')

    // Con «Mantener el mío», ⌘S guarda la versión del editor.
    await banner.getByRole('button', { name: 'Mantener el mío' }).click()
    await clickMenu(app, 'save')
    await expect(editorTab(win)).toHaveAttribute('data-dirty', 'false')
    expect(readFileSync(file, 'utf8')).toBe('mio ' + A_TS)
  } finally {
    await closeApp(app)
  }
})

test('con el teclado se llega a los botones del aviso: Escape desde el editor y Escape para volver', async () => {
  const { app, win, home } = await launchApp()
  try {
    makeProject(home)
    await openExplorer(win)
    await openFile(win, 'src/a.ts')
    await focusEditorStart(win)
    await win.keyboard.type('mio ')
    await runInConsole(win, 'echo nuevo >> src/a.ts', 'teclado')
    const banner = win.locator(BANNER)
    await expect(banner).toContainText('Este archivo cambió en el disco.')
    await expect(banner.locator('.editor__banner-text')).toHaveAttribute('title', /Esc/)
    const content = win.locator(`${EDITOR} .cm-content`)
    await expect(content).toBeFocused()

    // Tab indenta dentro del editor; Escape lleva el foco al aviso.
    await win.keyboard.press('Escape')
    await expect(banner.getByRole('button', { name: 'Recargar' })).toBeFocused()
    await win.keyboard.press('Tab')
    await expect(banner.getByRole('button', { name: 'Mantener el mío' })).toBeFocused()
    // Escape vuelve al editor, sin elegir nada.
    await win.keyboard.press('Escape')
    await expect(content).toBeFocused()
    await expect(banner).toContainText('Este archivo cambió en el disco.')
    await expect(win.locator(LINES).first()).toHaveText('mio export const a = 1')

    // Y desde el aviso se elige con el teclado.
    await win.keyboard.press('Escape')
    await win.keyboard.press('Tab')
    await win.keyboard.press('Enter')
    await expect(banner).toHaveCount(0)
    await expect(content).toBeFocused()
    await expect(editorTab(win)).toHaveAttribute('data-dirty', 'true')
  } finally {
    await closeApp(app)
  }
})

test('un aviso que apareció con la pestaña oculta se vuelve a anunciar al mostrarla, y solo esa vez', async () => {
  const { app, win, home } = await launchApp()
  try {
    makeProject(home)
    await openExplorer(win)
    await openFile(win, 'src/a.ts')
    await focusEditorStart(win)
    await win.keyboard.type('mio ')

    // El cambio de fuera llega con la consola a la vista: el editor está oculto.
    await win.locator(CONSOLE_TABS).locator('.tab__label').click()
    await typeInConsole(win, 'echo nuevo >> src/a.ts\n')
    const hidden = win.locator('[data-testid="editor"][data-active="false"] [data-testid="editor-banner"]')
    await expect(hidden).toBeAttached()
    // Se marca el elemento: si al mostrar la pestaña es otro, se volvió a montar
    // y su role="alert" se anuncia.
    await hidden.evaluate((el) => (el.dataset.marca = 'oculta'))

    await editorTab(win).locator('.tab__label').click()
    const banner = win.locator(BANNER)
    await expect(banner).toHaveAttribute('role', 'alert')
    await expect(banner).toContainText('Este archivo cambió en el disco.')
    await expect(banner).not.toHaveAttribute('data-marca', 'oculta')

    // Volver a la pestaña sin avisos nuevos no lo repite.
    await banner.evaluate((el) => (el.dataset.marca = 'vista'))
    await win.locator(CONSOLE_TABS).locator('.tab__label').click()
    await editorTab(win).locator('.tab__label').click()
    await expect(banner).toContainText('Este archivo cambió en el disco.')
    await expect(banner).toHaveAttribute('data-marca', 'vista')
  } finally {
    await closeApp(app)
  }
})

test('un archivo borrado por fuera muestra el aviso y ⌘S lo vuelve a crear', async () => {
  const { app, win, home } = await launchApp()
  try {
    const dir = makeProject(home)
    const file = join(dir, 'src', 'a.ts')
    await openExplorer(win)
    await openFile(win, 'src/a.ts')
    await expect(win.locator(LINES).first()).toBeVisible()

    await runInConsole(win, 'rm src/a.ts', 'borrado')
    expect(existsSync(file)).toBe(false)
    const banner = win.locator(BANNER)
    await expect(banner).toContainText('El archivo ya no existe.')
    await expect(banner).toHaveAttribute('role', 'alert')
    await expect(banner.getByRole('button', { name: 'Recargar' })).toHaveCount(0)
    // Lo que se veía sigue en el editor.
    await expect(win.locator(LINES)).toHaveText(['export const a = 1', 'export const b = 2', 'export const c = 3'])
    // Solo vive en el editor: la pestaña cuenta como sin guardar y cerrarla pregunta.
    await expect(editorTab(win)).toHaveAttribute('data-dirty', 'true')
    await clickMenu(app, 'close-console')
    const dialog = win.getByRole('dialog')
    await expect(dialog).toContainText('«a.ts» ya no existe en el disco.')
    await dialog.getByRole('button', { name: 'Cancelar', exact: true }).click()
    await expect(dialog).toHaveCount(0)
    await expect(editorTab(win)).toHaveCount(1)

    // La pestaña no tenía cambios, pero ⌘S igual vuelve a crear el archivo.
    await clickMenu(app, 'save')
    await expect(banner).toHaveCount(0)
    expect(readFileSync(file, 'utf8')).toBe(A_TS)
    await expect(editorTab(win)).toHaveAttribute('data-dirty', 'false')
  } finally {
    await closeApp(app)
  }
})

// Los atajos de la barra de estado con un editor activo.
const SHORTCUT = '[data-testid="statusbar-shortcut"]'
const shortcut = (win: Page, action: string) => win.locator(`${SHORTCUT}[data-action="${action}"]`)

test('con un editor activo, la barra muestra los atajos; con la consola activa, no', async () => {
  const { app, win, home } = await launchApp()
  try {
    makeProject(home)
    await openExplorer(win)
    await openFile(win, 'src/a.ts')
    await expect(win.locator(LINES).first()).toBeVisible()
    await expect(win.locator(SHORTCUT)).toHaveText(['⌘SGuardar', '⌘WCerrar', '⌘FBuscar', '⌘ZDeshacer'])
    await expect(shortcut(win, 'save')).toHaveAttribute('aria-keyshortcuts', 'Meta+S')
    await expect(shortcut(win, 'save')).toHaveAttribute('title', 'Guardar (⌘S)')
    await expect(shortcut(win, 'close')).toHaveAttribute('aria-keyshortcuts', 'Meta+W')
    await expect(shortcut(win, 'search')).toHaveAttribute('aria-keyshortcuts', 'Meta+F')
    await expect(shortcut(win, 'undo')).toHaveAttribute('aria-keyshortcuts', 'Meta+Z')

    await win.locator(CONSOLE_TABS).locator('.tab__label').click()
    await expect(win.locator(SHORTCUT)).toHaveCount(0)
    await expect(win.getByTestId('statusbar-cwd')).toBeVisible()
  } finally {
    await closeApp(app)
  }
})

test('los clics hacen lo mismo que los atajos: Guardar escribe el disco, Deshacer deshace y lo escrito después sigue llegando al editor', async () => {
  const { app, win, home } = await launchApp()
  try {
    const dir = makeProject(home)
    await openExplorer(win)
    await openFile(win, 'src/a.ts')
    await focusEditorStart(win)
    await expect(shortcut(win, 'save')).not.toHaveAttribute('data-pending', 'true')
    await win.keyboard.type('uno ')
    await expect(shortcut(win, 'save')).toHaveAttribute('data-pending', 'true')

    await shortcut(win, 'save').click()
    await expect(editorTab(win)).toHaveAttribute('data-dirty', 'false')
    await expect(shortcut(win, 'save')).not.toHaveAttribute('data-pending', 'true')
    expect(readFileSync(join(dir, 'src', 'a.ts'), 'utf8')).toBe('uno ' + A_TS)

    // Una pausa separa los dos grupos del historial: Deshacer quita solo «dos».
    await win.waitForTimeout(600)
    await win.keyboard.type('dos')
    await expect(win.locator(LINES).first()).toHaveText('uno dosexport const a = 1')
    await shortcut(win, 'undo').click()
    await expect(win.locator(LINES).first()).toHaveText('uno export const a = 1')
    await win.keyboard.type('tres ')
    await expect(win.locator(LINES).first()).toHaveText('uno tres export const a = 1')
  } finally {
    await closeApp(app)
  }
})

test('Buscar abre la búsqueda del editor con el foco en su campo', async () => {
  const { app, win, home } = await launchApp()
  try {
    makeProject(home)
    await openExplorer(win)
    await openFile(win, 'src/a.ts')
    await expect(win.locator(LINES).first()).toBeVisible()
    await shortcut(win, 'search').click()
    await expect(win.locator(`${EDITOR} .cm-search input[name="search"]`)).toBeFocused()
  } finally {
    await closeApp(app)
  }
})

test('Cerrar con cambios sin guardar pide la misma confirmación que ⌘W; sin cambios cierra sin preguntar', async () => {
  const { app, win, home } = await launchApp()
  try {
    makeProject(home)
    await openExplorer(win)
    await openFile(win, 'src/a.ts')
    await focusEditorStart(win)
    await win.keyboard.type('x')

    await shortcut(win, 'close').click()
    const dialog = win.getByRole('dialog')
    await expect(dialog).toContainText('a.ts')
    await expect(dialog.getByRole('button')).toHaveText(['Cancelar', 'No guardar', 'Guardar'])
    await dialog.getByRole('button', { name: 'No guardar', exact: true }).click()
    await expect(editorTab(win)).toHaveCount(0)

    await openFile(win, 'src/a.ts')
    await expect(win.locator(LINES).first()).toBeVisible()
    await shortcut(win, 'close').click()
    await expect(editorTab(win)).toHaveCount(0)
    await expect(dialog).toHaveCount(0)
  } finally {
    await closeApp(app)
  }
})

test('un archivo que no se puede editar solo ofrece Cerrar', async () => {
  const { app, win, home } = await launchApp()
  try {
    makeProject(home)
    await openExplorer(win)
    await openFile(win, 'grande.txt')
    await expect(win.getByTestId('editor-blocked')).toBeVisible()
    await expect(win.locator(SHORTCUT)).toHaveText(['⌘WCerrar'])
  } finally {
    await closeApp(app)
  }
})

test('en una ventana angosta, los atajos se esconden enteros, de derecha a izquierda, y el archivo y el cursor se leen completos', async () => {
  const { app, win, home } = await launchApp()
  try {
    makeProject(home)
    await openExplorer(win)
    await openFile(win, 'src/a.ts')
    await expect(win.locator(LINES).first()).toBeVisible()
    // Sin la barra lateral y con el panel de herramientas abierto, al editor le
    // quedan unos 430 px: no caben los cuatro atajos junto al archivo y el cursor.
    await win.getByTestId('toggle-sidebar').click()
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setSize(820, 600))
    await expect.poll(() => win.evaluate(() => window.innerWidth)).toBe(820)
    await nextFrames(win)

    const layout = await win.evaluate(() => {
      const bar = document.querySelector('[data-testid="statusbar"]')!.getBoundingClientRect()
      const inside = (r: DOMRect) => r.top >= bar.top - 0.5 && r.bottom <= bar.bottom + 0.5 && r.left >= bar.left - 0.5 && r.right <= bar.right + 0.5
      // Cada atajo se ve entero, queda fuera (debajo de la barra) o, si está mal, cortado.
      const shortcuts = [...document.querySelectorAll('[data-testid="statusbar-shortcut"]')].map((el) => {
        const r = el.getBoundingClientRect()
        if (inside(r)) return 'visible'
        return r.top >= bar.bottom - 0.5 ? 'oculto' : 'cortado'
      })
      const file = document.querySelector<HTMLElement>('[data-testid="statusbar-file"]')!
      const cursor = document.querySelector('[data-testid="statusbar-cursor"]')!
      return { shortcuts, fileWhole: file.scrollWidth <= file.clientWidth, cursorInside: inside(cursor.getBoundingClientRect()) }
    })
    expect(layout.shortcuts).not.toContain('cortado')
    expect(layout.shortcuts).toContain('oculto')
    expect(layout.shortcuts[0]).toBe('visible')
    // Los ocultos van al final: después del primero oculto no hay ninguno visible.
    expect(layout.shortcuts.slice(layout.shortcuts.indexOf('oculto'))).not.toContain('visible')
    expect(layout.fileWhole).toBe(true)
    expect(layout.cursorInside).toBe(true)
  } finally {
    await closeApp(app)
  }
})

test('al achicar la ventana de a poco, ningún atajo queda cortado a la mitad, ni siquiera cuando al contenedor le queda menos que el primero', async () => {
  const { app, win, home } = await launchApp()
  try {
    const dir = makeProject(home)
    // Con un nombre así de largo, entre 820 y 720 px de ventana (su mínimo) al
    // contenedor de los atajos le queda menos de lo que mide «⌘S Guardar».
    writeFileSync(join(dir, 'src', 'archivo-con-nombre-largo.ts'), A_TS)
    await openExplorer(win)
    await openFile(win, 'src/archivo-con-nombre-largo.ts')
    await expect(win.locator(LINES).first()).toBeVisible()
    await win.getByTestId('toggle-sidebar').click()

    let crossedBand = false
    for (let width = 820; width >= 720; width -= 5) {
      await app.evaluate(({ BrowserWindow }, w) => BrowserWindow.getAllWindows()[0]?.setSize(w, 600), width)
      await expect.poll(() => win.evaluate(() => window.innerWidth)).toBe(width)
      await nextFrames(win)
      const step = await win.evaluate(() => {
        const box = document.querySelector('[data-testid="statusbar-shortcuts"]')!.getBoundingClientRect()
        const first = document.querySelector('[data-testid="statusbar-shortcut"]')!.getBoundingClientRect()
        const states = [...document.querySelectorAll('[data-testid="statusbar-shortcut"]')].map((el) => {
          const r = el.getBoundingClientRect()
          if (r.top >= box.bottom - 0.5) return 'oculto'
          const whole = r.left >= box.left - 0.5 && r.right <= box.right + 0.5 && r.top >= box.top - 0.5 && r.bottom <= box.bottom + 0.5
          return whole ? 'visible' : 'cortado'
        })
        return { states, inBand: box.width > 0.5 && box.width < first.width - 0.5 }
      })
      if (step.inBand) crossedBand = true
      expect(step.states, `con ${width} px de ventana`).not.toContain('cortado')
    }
    expect(crossedBand).toBe(true)
  } finally {
    await closeApp(app)
  }
})
