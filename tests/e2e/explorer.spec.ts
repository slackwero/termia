import { test, expect, type Page } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, symlinkSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { ACTIVE_ROWS, clickMenu, closeApp, launchApp, typeInConsole } from './helpers'

const RARO = `con espacio y ñ 'comilla' "doble" $x.txt`
const ROW = '[data-testid="explorer-row"]'
const TABS = '[data-testid="tab"]'
const EDITOR_TABS = '[data-testid="tab"][data-kind="editor"]'
const CONSOLE_TABS = '[data-testid="tab"][data-kind="console"]'

// La fila de una ruta relativa sin comillas (las raras se buscan por su texto).
const row = (win: Page, rel: string) => win.locator(`${ROW}[data-rel="${rel}"]`)

// Un proyecto git temporal dentro de la carpeta personal de la prueba: un
// `.gitignore` con `dist/`, `src/a.ts`, `README.md`, un archivo con un nombre
// difícil de citar, un enlace hacia /tmp y, si se pide, una carpeta con 5000
// archivos.
function makeProject(home: string, name: string, opts: { grande?: boolean } = {}): string {
  const dir = join(home, 'proyectos', name)
  mkdirSync(join(dir, 'src'), { recursive: true })
  mkdirSync(join(dir, 'dist'))
  execFileSync('git', ['init', '-q', dir])
  writeFileSync(join(dir, '.gitignore'), 'dist/\n')
  writeFileSync(join(dir, 'dist', 'salida.js'), '')
  writeFileSync(join(dir, 'src', 'a.ts'), 'export const a = 1\n')
  writeFileSync(join(dir, 'README.md'), '# Demo\n')
  writeFileSync(join(dir, RARO), '')
  symlinkSync('/tmp', join(dir, 'enlace'))
  if (opts.grande) {
    mkdirSync(join(dir, 'grande'))
    for (let i = 0; i < 5000; i++) writeFileSync(join(dir, 'grande', `f${String(i).padStart(4, '0')}.txt`), '')
  }
  return dir
}

// Entra al proyecto desde la consola y abre el panel en el Explorador.
async function openExplorer(win: Page, name: string): Promise<void> {
  await typeInConsole(win, `cd ~/proyectos/${name}\n`)
  await win.getByTestId('toggle-tools').click()
  await expect(row(win, '')).toContainText(name)
}

test('la raíz va en orden, lo ignorado en cursiva, el enlace marcado, y un clic abre el archivo en una pestaña', async () => {
  const { app, win, home } = await launchApp()
  try {
    makeProject(home, 'demo')
    await openExplorer(win, 'demo')
    await expect(row(win, 'README.md')).toBeVisible()

    // Carpetas primero y después archivos, cada grupo por nombre.
    const top = await win.locator(`${ROW}[data-depth="1"]`).evaluateAll((els) => els.map((e) => e.getAttribute('data-rel')))
    const pos = ['.git', 'dist', 'src', 'README.md'].map((n) => top.indexOf(n))
    expect(pos.every((p) => p >= 0)).toBe(true)
    expect(pos).toEqual([...pos].sort((a, b) => a - b))

    await expect(row(win, 'dist')).toHaveAttribute('data-ignored', 'true')
    await expect(row(win, 'src')).toHaveAttribute('data-ignored', 'false')
    expect(await row(win, 'dist').evaluate((el) => getComputedStyle(el.querySelector('.explorer__name')!).fontStyle)).toBe('italic')
    // Y más tenue que lo demás.
    const opacity = (rel: string): Promise<number> =>
      row(win, rel).evaluate((el) => Number(getComputedStyle(el.querySelector('.explorer__name')!).opacity))
    expect(await opacity('dist')).toBeLessThan(1)
    expect(await opacity('src')).toBe(1)

    // El enlace que sale del proyecto está marcado y no abre nada.
    const enlace = row(win, 'enlace')
    await expect(enlace).toHaveAttribute('data-kind', 'link-outside')
    await enlace.click()
    await expect(win.locator(TABS)).toHaveCount(1)
    await expect(win.locator(`${ROW}[data-depth="2"]`)).toHaveCount(0)

    // Desplegar y abrir.
    await row(win, 'src').click()
    await expect(row(win, 'src/a.ts')).toBeVisible()
    await row(win, 'src/a.ts').click()
    const editor = win.locator(EDITOR_TABS)
    await expect(editor).toHaveCount(1)
    await expect(editor).toHaveAttribute('data-active', 'true')
    await expect(editor).toContainText('a.ts')
    await expect(editor.locator('.tab__label')).toHaveAttribute('title', 'src/a.ts')
    await expect(win.locator(CONSOLE_TABS)).toHaveAttribute('data-active', 'false')
    await expect(win.locator('[data-testid="editor"][data-active="true"] .cm-line')).toHaveText(['export const a = 1'])
    await expect(win.locator('[data-testid="terminal"][data-active="true"]')).toHaveCount(0)
    await expect(row(win, 'src/a.ts')).toHaveAttribute('data-active', 'true')

    // Con un editor activo, Consolas abiertas no resalta ninguna consola.
    await win.getByRole('button', { name: 'Consolas abiertas' }).click()
    await expect(win.locator('[data-testid="console-row"]')).toHaveCount(1)
    await expect(win.locator('[data-testid="console-row"][data-active="true"]')).toHaveCount(0)

    // Cerrar el editor vuelve a mostrar la consola.
    await editor.getByRole('button', { name: 'Cerrar a.ts' }).click()
    await expect(editor).toHaveCount(0)
    await expect(win.locator(CONSOLE_TABS)).toHaveAttribute('data-active', 'true')
    await expect(win.locator('[data-testid="terminal"][data-active="true"]')).toHaveCount(1)
    await expect(row(win, 'src/a.ts')).toHaveAttribute('data-active', 'false')
  } finally {
    await closeApp(app)
  }
})

test('lo que la consola crea o borra aparece y desaparece solo, y una carpeta de 5000 archivos se despliega sin frenar la consola', async () => {
  const { app, win, home } = await launchApp()
  try {
    const dir = makeProject(home, 'demo', { grande: true })
    await openExplorer(win, 'demo')
    await row(win, 'src').click()
    await expect(row(win, 'src/a.ts')).toBeVisible()

    await typeInConsole(win, 'touch src/b.ts\n')
    await expect.poll(() => existsSync(join(dir, 'src', 'b.ts'))).toBe(true)
    await expect(row(win, 'src/b.ts')).toBeVisible({ timeout: 1000 })
    await typeInConsole(win, 'rm src/b.ts\n')
    await expect.poll(() => existsSync(join(dir, 'src', 'b.ts'))).toBe(false)
    await expect(row(win, 'src/b.ts')).toHaveCount(0, { timeout: 1000 })
    // Lo desplegado sigue desplegado.
    await expect(row(win, 'src/a.ts')).toBeVisible()

    const started = Date.now()
    await row(win, 'grande').click()
    await expect(row(win, 'grande/f0000.txt')).toBeVisible({ timeout: 2000 })
    expect(Date.now() - started).toBeLessThan(2000)
    // Solo se dibujan las filas que se ven, no las 5000.
    expect(await win.locator(ROW).count()).toBeLessThan(200)

    await typeInConsole(win, 'echo ok-$((3+4))\n')
    await expect(win.locator(ACTIVE_ROWS)).toContainText('ok-7')
  } finally {
    await closeApp(app)
  }
})

test('el clic derecho escribe en la consola la ruta citada y copia la ruta relativa', async () => {
  const { app, win, home } = await launchApp()
  // El portapapeles es el del sistema: se deja como estaba.
  const before = await app.evaluate(({ clipboard }) => clipboard.readText())
  const clipboard = () => app.evaluate(({ clipboard }) => clipboard.readText())
  try {
    const dir = makeProject(home, 'demo')
    await openExplorer(win, 'demo')

    // El pegado de zsh (bracketed paste) deja una marca: así se ve que la ruta
    // llega como texto pegado y no como teclas sueltas.
    await typeInConsole(win, 'marca-pegado() { typeset -g PEGADO=si; zle .bracketed-paste }; zle -N bracketed-paste marca-pegado\n')
    // Con `ls ` ya escrito, la ruta completa el comando y lista ese archivo.
    await typeInConsole(win, 'ls ')
    await win.locator(ROW, { hasText: 'con espacio' }).click({ button: 'right' })
    const menu = win.getByRole('menu')
    await expect(menu.getByRole('menuitem')).toHaveText([
      'Copiar ruta',
      'Copiar ruta relativa',
      'Mostrar en Finder',
      'Escribir la ruta en la consola'
    ])
    await menu.getByRole('menuitem', { name: 'Escribir la ruta en la consola' }).click()
    await expect(menu).toHaveCount(0)
    await expect(win.locator(ACTIVE_ROWS)).toContainText(`ls '${dir}/con espacio`)
    // Sin Enter: si la ruta hubiera corrido sola, lo que sigue sería una línea
    // que empieza con `&&` y la shell no imprimiría el listado-2.
    await typeInConsole(win, ' && echo listado-$((1+1)) pegado-$PEGADO\n')
    await expect(win.locator(ACTIVE_ROWS)).toContainText('listado-2 pegado-si')
    await expect(win.locator(ACTIVE_ROWS)).not.toContainText('No such file')

    await row(win, 'src').click()
    await row(win, 'src/a.ts').click({ button: 'right' })
    await win.getByRole('menuitem', { name: 'Copiar ruta relativa' }).click()
    await expect.poll(clipboard).toBe('src/a.ts')
    await row(win, 'src/a.ts').click({ button: 'right' })
    await win.getByRole('menuitem', { name: 'Copiar ruta', exact: true }).click()
    await expect.poll(clipboard).toBe(join(dir, 'src', 'a.ts'))
    // El clic derecho no abre el archivo.
    await expect(win.locator(EDITOR_TABS)).toHaveCount(0)
  } finally {
    await app.evaluate(({ clipboard }, text) => clipboard.writeText(text), before).catch(() => {})
    await closeApp(app)
  }
})

test('con el teclado se recorre el árbol, → despliega y Enter abre', async () => {
  const { app, win, home } = await launchApp()
  try {
    const dir = join(home, 'proyectos', 'teclado')
    mkdirSync(join(dir, 'lib'), { recursive: true })
    writeFileSync(join(dir, 'lib', 'x.ts'), '')
    writeFileSync(join(dir, 'notas.md'), '')
    await openExplorer(win, 'teclado')
    await expect(row(win, 'notas.md')).toBeVisible()

    await win.getByRole('tree').focus()
    await win.keyboard.press('ArrowDown')
    await win.keyboard.press('ArrowDown')
    await expect(row(win, 'lib')).toHaveAttribute('aria-selected', 'true')
    await win.keyboard.press('ArrowRight')
    await expect(row(win, 'lib')).toHaveAttribute('aria-expanded', 'true')
    await expect(row(win, 'lib/x.ts')).toBeVisible()
    await win.keyboard.press('ArrowDown')
    await win.keyboard.press('Enter')
    await expect(win.locator(EDITOR_TABS)).toContainText('x.ts')
    await expect(row(win, 'lib/x.ts')).toHaveAttribute('data-active', 'true')

    // ← sobre un archivo sube a su carpeta; otra vez la pliega.
    await win.keyboard.press('ArrowLeft')
    await expect(row(win, 'lib')).toHaveAttribute('aria-selected', 'true')
    await win.keyboard.press('ArrowLeft')
    await expect(row(win, 'lib')).toHaveAttribute('aria-expanded', 'false')
    await expect(row(win, 'lib/x.ts')).toHaveCount(0)
  } finally {
    await closeApp(app)
  }
})

test('lo desplegado se recuerda por proyecto al cambiar de consola', async () => {
  const { app, win, home } = await launchApp()
  try {
    makeProject(home, 'uno')
    const dos = join(home, 'proyectos', 'dos')
    mkdirSync(join(dos, 'docs'), { recursive: true })
    execFileSync('git', ['init', '-q', dos])
    writeFileSync(join(dos, 'docs', 'guia.md'), '')

    await openExplorer(win, 'uno')
    await row(win, 'src').click()
    await expect(row(win, 'src/a.ts')).toBeVisible()

    await clickMenu(app, 'new-console')
    await expect(win.locator(TABS)).toHaveCount(2)
    await typeInConsole(win, 'cd ~/proyectos/dos\n')
    await expect(row(win, '')).toContainText('dos')
    await expect(row(win, 'docs')).toBeVisible()
    await expect(row(win, 'src')).toHaveCount(0)

    await win.locator(TABS).first().locator('.tab__label').click()
    await expect(row(win, '')).toContainText('uno')
    await expect(row(win, 'src')).toHaveAttribute('aria-expanded', 'true')
    await expect(row(win, 'src/a.ts')).toBeVisible()
  } finally {
    await closeApp(app)
  }
})

test('Escape con el panel de Explicar visible cierra primero el menú del explorador, y el siguiente cierra la explicación', async () => {
  const { app, win, home } = await launchApp({ env: { TERMIA_CLAUDE_BIN: resolve(__dirname, 'fixtures/fake-claude.sh') } })
  try {
    makeProject(home, 'demo')
    await openExplorer(win, 'demo')
    await typeInConsole(win, 'false\n')
    await win.locator('[data-testid="statusbar-explain"]').click()
    const explain = win.locator('[data-testid="explain-panel"]')
    await expect(explain).toContainText('EXPLICACIÓN FALSA')

    await row(win, 'README.md').click({ button: 'right' })
    const menu = win.getByRole('menu')
    await expect(menu).toBeVisible()
    await win.keyboard.press('Escape')
    await expect(menu).toHaveCount(0)
    await expect(explain).toBeVisible()

    await win.keyboard.press('Escape')
    await expect(explain).toHaveCount(0)
  } finally {
    await closeApp(app)
  }
})

test('«Escribir la ruta en la consola» se deshabilita, con su motivo, si el nombre tiene un carácter de control', async () => {
  const { app, win, home } = await launchApp()
  try {
    const dir = makeProject(home, 'demo')
    writeFileSync(join(dir, 'raro\nsalto.txt'), '')
    await openExplorer(win, 'demo')

    await win.locator(ROW, { hasText: 'salto.txt' }).click({ button: 'right' })
    const escribir = win.getByRole('menuitem', { name: 'Escribir la ruta en la consola' })
    await expect(escribir).toBeDisabled()
    await expect(escribir).toHaveAttribute('title', /carácter de control/)
    await win.keyboard.press('Escape')

    // Con un nombre normal, y una consola viva, sigue habilitada.
    await row(win, 'README.md').click({ button: 'right' })
    await expect(win.getByRole('menuitem', { name: 'Escribir la ruta en la consola' })).toBeEnabled()
  } finally {
    await closeApp(app)
  }
})

test('el archivo activo se resalta en su carpeta plegada y vuelve a su fila al desplegarla', async () => {
  const { app, win, home } = await launchApp()
  try {
    makeProject(home, 'demo')
    await openExplorer(win, 'demo')
    await row(win, 'src').click()
    await row(win, 'src/a.ts').click()
    await expect(row(win, 'src/a.ts')).toHaveAttribute('data-active', 'true')

    await row(win, 'src').click()
    await expect(row(win, 'src/a.ts')).toHaveCount(0)
    await expect(row(win, 'src')).toHaveAttribute('data-active', 'true')
    await expect(row(win, 'README.md')).toHaveAttribute('data-active', 'false')

    await row(win, 'src').click()
    await expect(row(win, 'src/a.ts')).toHaveAttribute('data-active', 'true')
    await expect(row(win, 'src')).toHaveAttribute('data-active', 'false')
  } finally {
    await closeApp(app)
  }
})

test('el menú del explorador se recorre con las flechas, y se cierra al desplazar el árbol o al perder la ventana el foco', async () => {
  const { app, win, home } = await launchApp()
  try {
    makeProject(home, 'demo', { grande: true })
    await openExplorer(win, 'demo')
    const menu = win.getByRole('menu')
    const items = menu.getByRole('menuitem')

    // Flechas: el foco recorre las opciones, con vuelta en los extremos.
    await row(win, 'README.md').click({ button: 'right' })
    await expect(items.first()).toBeFocused()
    await win.keyboard.press('ArrowDown')
    await expect(items.nth(1)).toBeFocused()
    await win.keyboard.press('ArrowUp')
    await expect(items.first()).toBeFocused()
    await win.keyboard.press('ArrowUp')
    await expect(items.last()).toBeFocused()
    await win.keyboard.press('ArrowDown')
    await expect(items.first()).toBeFocused()
    await win.keyboard.press('End')
    await expect(items.last()).toBeFocused()
    await win.keyboard.press('Home')
    await expect(items.first()).toBeFocused()
    await win.keyboard.press('Escape')
    await expect(menu).toHaveCount(0)
    await expect(win.getByRole('tree')).toBeFocused()

    // Al perder la ventana el foco, el menú se cierra.
    await row(win, 'README.md').click({ button: 'right' })
    await expect(menu).toBeVisible()
    await win.evaluate(() => window.dispatchEvent(new Event('blur')))
    await expect(menu).toHaveCount(0)

    // Al desplazar el árbol, también.
    await row(win, 'grande').click()
    await expect(row(win, 'grande/f0000.txt')).toBeVisible()
    await row(win, 'grande/f0000.txt').click({ button: 'right' })
    await expect(menu).toBeVisible()
    await win.getByRole('tree').evaluate((el) => {
      el.scrollTop = 400
    })
    await expect(menu).toHaveCount(0)
  } finally {
    await closeApp(app)
  }
})

test('si el foco sale del menú del explorador por un atajo (⌘2 a un editor), el menú se cierra y las flechas quedan en el editor', async () => {
  const { app, win, home } = await launchApp()
  try {
    const dir = makeProject(home, 'demo')
    writeFileSync(join(dir, 'lineas.txt'), 'uno\ndos\ntres\n')
    await openExplorer(win, 'demo')
    await row(win, 'lineas.txt').click()
    await expect(win.locator(EDITOR_TABS)).toHaveAttribute('data-active', 'true')
    const content = win.locator('[data-testid="editor"][data-active="true"] .cm-content')
    await content.click()
    await win.keyboard.press('Meta+ArrowUp')
    await expect(win.getByTestId('statusbar-cursor')).toHaveText('Ln 1, Col 1')
    await clickMenu(app, 'go-to-1')
    await expect(win.locator(CONSOLE_TABS)).toHaveAttribute('data-active', 'true')

    // Con el menú abierto y el foco en él, ⌘2 activa el editor y le da el foco.
    const menu = win.getByRole('menu')
    await row(win, 'README.md').click({ button: 'right' })
    await expect(menu.getByRole('menuitem').first()).toBeFocused()
    await clickMenu(app, 'go-to-2')
    await expect(content).toBeFocused()

    // La flecha mueve el cursor del editor, y el menú no se lleva el foco, ni por
    // un momento (CodeMirror lo recupera al escribir su selección, así que se
    // anota cada elemento que lo recibe).
    await win.evaluate(() => {
      const g = window as unknown as { __focos: string[] }
      g.__focos = []
      document.addEventListener('focusin', (e) => g.__focos.push((e.target as HTMLElement).getAttribute('role') ?? (e.target as HTMLElement).className))
    })
    await win.keyboard.press('ArrowDown')
    await expect(win.getByTestId('statusbar-cursor')).toHaveText('Ln 2, Col 1')
    await expect(content).toBeFocused()
    expect(await win.evaluate(() => (window as unknown as { __focos: string[] }).__focos)).not.toContain('menuitem')
    // Y el menú, que ya no tenía el foco, se cerró.
    await expect(menu).toHaveCount(0)
  } finally {
    await closeApp(app)
  }
})

test('el árbol muestra un indicador de foco visible, también sin fila elegida', async () => {
  const { app, win, home } = await launchApp()
  try {
    makeProject(home, 'demo')
    await openExplorer(win, 'demo')
    const tree = win.getByRole('tree')
    const outline = (): Promise<{ style: string; width: string }> =>
      tree.evaluate((el) => ({ style: getComputedStyle(el).outlineStyle, width: getComputedStyle(el).outlineWidth }))
    // Con Tab, tras el botón de cerrar, el foco llega al árbol sin ninguna fila elegida.
    await win.getByTestId('tools-close').focus()
    expect((await outline()).style).toBe('none')
    await win.keyboard.press('Tab')
    await expect(tree).toBeFocused()
    await expect(win.locator('.explorer__row--cursor')).toHaveCount(0)
    const focused = await outline()
    expect(focused.style).not.toBe('none')
    expect(focused.width).not.toBe('0px')
  } finally {
    await closeApp(app)
  }
})

test('un cambio en vivo conserva la posición de desplazamiento del árbol', async () => {
  const { app, win, home } = await launchApp()
  try {
    const dir = makeProject(home, 'demo', { grande: true })
    await openExplorer(win, 'demo')
    await row(win, 'grande').click()
    await expect(row(win, 'grande/f0000.txt')).toBeVisible()
    const tree = win.getByRole('tree')
    const alto = (): Promise<number> => win.locator('.explorer__rows').evaluate((el) => el.getBoundingClientRect().height)
    const before = await alto()

    await tree.evaluate((el) => {
      el.scrollTop = 2200
    })
    await expect.poll(() => tree.evaluate((el) => el.scrollTop)).toBe(2200)
    await expect(row(win, 'grande/f0100.txt')).toBeVisible()

    await typeInConsole(win, 'touch grande/zzz-nuevo.txt\n')
    await expect.poll(() => existsSync(join(dir, 'grande', 'zzz-nuevo.txt'))).toBe(true)
    // El árbol creció una fila: el cambio ya llegó.
    await expect.poll(alto).toBeGreaterThan(before)
    expect(await tree.evaluate((el) => el.scrollTop)).toBe(2200)
    await expect(row(win, 'grande/f0100.txt')).toBeVisible()
  } finally {
    await closeApp(app)
  }
})
