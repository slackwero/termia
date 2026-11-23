import { test, expect, type Page } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ACTIVE_ROWS, clickMenu, closeApp, launchApp, typeInConsole } from './helpers'

const INPUT = '[data-testid="search-input"]'
const FILE = '[data-testid="search-file"]'
const MATCH = '[data-testid="search-match"]'
const EDITOR = '[data-testid="editor"][data-active="true"]'

// La primera búsqueda espera al entorno de las herramientas (la shell de login).
const slow = { timeout: 15_000 }

const file = (win: Page, rel: string) => win.locator(`${FILE}[data-rel="${rel}"]`)

// Un proyecto git temporal con `.gitignore` (`dist/`), `src/a.ts` con `Foo foo`,
// `dist/x.ts` con `foo` y `notas.md` con `(foo)`.
function makeProject(home: string, name: string, opts: { masiva?: boolean } = {}): string {
  const dir = join(home, 'proyectos', name)
  mkdirSync(join(dir, 'src'), { recursive: true })
  mkdirSync(join(dir, 'dist'))
  execFileSync('git', ['init', '-q', dir])
  writeFileSync(join(dir, '.gitignore'), 'dist/\n')
  writeFileSync(join(dir, 'src', 'a.ts'), 'Foo foo\nsegunda línea\n')
  writeFileSync(join(dir, 'dist', 'x.ts'), 'foo\n')
  writeFileSync(join(dir, 'notas.md'), '(foo)\n')
  if (opts.masiva) writeFileSync(join(dir, 'muchas.txt'), 'foo\n'.repeat(2100))
  return dir
}

// Entra al proyecto y abre el panel en la búsqueda.
async function openSearch(win: Page, name: string): Promise<void> {
  await typeInConsole(win, `cd ~/proyectos/${name}\n`)
  // Con el prompt ya en la carpeta, el panel conoce el proyecto.
  await expect(win.locator(ACTIVE_ROWS)).toContainText(`${name} %`, { timeout: 15_000 })
  await win.getByTestId('toggle-tools').click()
  await win.getByRole('tab', { name: 'Búsqueda' }).click()
  await expect(win.locator(INPUT)).toBeVisible(slow)
}

test('busca mientras se escribe, con Aa y .* , y avisa de una expresión inválida', async () => {
  const { app, win, home } = await launchApp()
  try {
    makeProject(home, 'demo')
    await openSearch(win, 'demo')

    await win.locator(INPUT).fill('foo')
    await expect(file(win, 'src/a.ts')).toContainText('src/a.ts (2)', slow)
    await expect(file(win, 'notas.md')).toContainText('notas.md (1)')
    await expect(file(win, 'dist/x.ts')).toHaveCount(0)
    // Lo encontrado va resaltado, como texto.
    await expect(file(win, 'src/a.ts').locator('mark')).toHaveText(['Foo', 'foo'])

    await win.getByTestId('search-case').click()
    await expect(file(win, 'src/a.ts')).toContainText('src/a.ts (1)')
    await win.getByTestId('search-case').click()
    await expect(file(win, 'src/a.ts')).toContainText('src/a.ts (2)')

    await win.getByTestId('search-regex').click()
    await win.locator(INPUT).fill('(foo')
    await expect(win.getByTestId('search-error')).toHaveText('La expresión regular no es válida.')
    await expect(win.locator(FILE)).toHaveCount(0)

    await win.getByTestId('search-regex').click()
    await expect(file(win, 'notas.md')).toContainText('notas.md (1)')
    await expect(win.getByTestId('search-error')).toHaveCount(0)
  } finally {
    await closeApp(app)
  }
})

test('un clic en la coincidencia abre el archivo con lo encontrado seleccionado', async () => {
  const { app, win, home } = await launchApp()
  try {
    makeProject(home, 'demo')
    await openSearch(win, 'demo')
    await win.locator(INPUT).fill('foo')
    await expect(file(win, 'src/a.ts')).toContainText('(2)', slow)

    await file(win, 'src/a.ts').locator(`${MATCH}[data-line="1"]`).click()
    await expect(win.locator('[data-testid="tab"][data-kind="editor"]')).toHaveAttribute('data-active', 'true')
    await expect(win.locator(`${EDITOR} .cm-selectionBackground`).first()).toBeVisible()
    const selected = await win.evaluate(() => window.getSelection()?.toString() ?? '')
    expect(selected.toLowerCase()).toBe('foo')
    // El foco quedó en el editor.
    await expect(win.locator(`${EDITOR} .cm-content`)).toBeFocused()
  } finally {
    await closeApp(app)
  }
})

test('en una línea de miles de caracteres, el clic selecciona la coincidencia y no otras columnas', async () => {
  const { app, win, home } = await launchApp()
  try {
    const dir = makeProject(home, 'demo')
    // 5001 caracteres con la aguja en las columnas 4000–4005: el resultado muestra la línea recortada.
    writeFileSync(join(dir, 'largo.txt'), 'a'.repeat(4000) + 'AGUJA' + 'b'.repeat(996) + '\n')
    await openSearch(win, 'demo')
    await win.locator(INPUT).fill('AGUJA')
    await expect(file(win, 'largo.txt')).toContainText('(1)', slow)

    await file(win, 'largo.txt').locator(`${MATCH}[data-line="1"]`).click()
    await expect(win.locator(`${EDITOR} .cm-content`)).toBeFocused()
    // El cursor queda al final de lo seleccionado: columna 4005 (desde 0), la 4006 en la barra.
    await expect(win.getByTestId('statusbar-cursor')).toHaveText('Ln 1, Col 4006')
    const selected = await win.evaluate(() => window.getSelection()?.toString() ?? '')
    expect(selected).toBe('AGUJA')
  } finally {
    await closeApp(app)
  }
})

test('⇧⌘F abre la búsqueda con el texto seleccionado del editor y el foco en el campo', async () => {
  const { app, win, home } = await launchApp()
  try {
    makeProject(home, 'demo')
    await openSearch(win, 'demo')
    await win.locator(INPUT).fill('foo')
    await file(win, 'src/a.ts').locator(`${MATCH}[data-line="1"]`).click()
    await expect(win.locator(`${EDITOR} .cm-content`)).toBeFocused()

    // Con la ventana en el Explorador, ⇧⌘F la lleva a la búsqueda.
    await win.getByRole('tab', { name: 'Explorador' }).click()
    await expect(win.locator(INPUT)).toHaveCount(0)
    await win.locator(`${EDITOR} .cm-content`).click({ position: { x: 2, y: 5 } })
    await win.keyboard.press('Meta+ArrowUp')
    await win.keyboard.press('Shift+ArrowRight')
    await win.keyboard.press('Shift+ArrowRight')
    await win.keyboard.press('Shift+ArrowRight')
    await clickMenu(app, 'global-search')
    await expect(win.getByRole('tab', { name: 'Búsqueda' })).toHaveAttribute('aria-selected', 'true')
    await expect(win.locator(INPUT)).toHaveValue('Foo')
    await expect(win.locator(INPUT)).toBeFocused()
  } finally {
    await closeApp(app)
  }
})

test('con más de 2000 coincidencias se avisa del tope', async () => {
  const { app, win, home } = await launchApp()
  try {
    makeProject(home, 'demo', { masiva: true })
    await openSearch(win, 'demo')
    await win.locator(INPUT).fill('foo')
    await expect(win.getByTestId('search-limit')).toContainText('Se muestran las primeras 2000', slow)
  } finally {
    await closeApp(app)
  }
})

test('una línea minificada enorme no se muestra y se avisa, en vez de decir «Sin resultados»', async () => {
  const { app, win, home } = await launchApp()
  try {
    const dir = makeProject(home, 'demo')
    // Una sola línea de 1,2 MB: su resultado de rg pasa del tope de una línea (1 MB).
    writeFileSync(join(dir, 'vendor.min.js'), 'x'.repeat(1_200_000) + 'AGUJA' + '\n')
    await openSearch(win, 'demo')
    await win.locator(INPUT).fill('AGUJA')
    await expect(win.getByTestId('search-skipped')).toHaveText(
      'Una línea es demasiado larga y no se muestra (de un archivo minificado, por ejemplo).',
      slow
    )
    await expect(win.locator(FILE)).toHaveCount(0)
    await expect(win.getByText('Sin resultados.')).toHaveCount(0)
  } finally {
    await closeApp(app)
  }
})

test('escribir con pausas deja solo los resultados de la última búsqueda, aunque las viejas lleguen tarde', async () => {
  // Las búsquedas de menos de 3 letras responden 1,5 s tarde: llegan después de la de `foo`.
  const { app, win, home } = await launchApp({ env: { TERMIA_SEARCH_SLOW_MS: '1500' } })
  try {
    makeProject(home, 'demo')
    writeFileSync(join(home, 'proyectos', 'demo', 'otro.txt'), 'fa\nfo\n')
    await openSearch(win, 'demo')
    // Más de 250 ms entre teclas: se lanza una búsqueda por cada una (f, fo, foo).
    await win.locator(INPUT).pressSequentially('foo', { delay: 400 })
    await expect(file(win, 'src/a.ts')).toContainText('src/a.ts (2)', slow)
    // Espera a que salgan las respuestas tardías de `f` y `fo` (la señal viene del gancho de pruebas)
    // y a que la interfaz las reciba: no deben pisar lo de `foo`.
    await expect.poll(() => app.evaluate(() => (globalThis as { termiaSlowSearchesDone?: number }).termiaSlowSearchesDone ?? 0), slow).toBe(2)
    await win.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))
    await expect(file(win, 'otro.txt')).toHaveCount(0)
    await expect(file(win, 'src/a.ts')).toContainText('src/a.ts (2)')
    await expect(win.locator(FILE)).toHaveCount(2)
  } finally {
    await closeApp(app)
  }
})

test('«Buscando…» aparece mientras se busca y desaparece al terminar, sin mover los resultados', async () => {
  // Las búsquedas de menos de 3 letras responden 1,5 s tarde: da tiempo a ver «Buscando…».
  const { app, win, home } = await launchApp({ env: { TERMIA_SEARCH_SLOW_MS: '1500' } })
  try {
    makeProject(home, 'demo')
    await openSearch(win, 'demo')
    await win.locator(INPUT).fill('foo')
    await expect(file(win, 'src/a.ts')).toContainText('src/a.ts (2)', slow)
    const pending = win.getByTestId('search-pending')
    await expect(pending).toHaveCount(0)
    const antes = await win.locator(FILE).first().boundingBox()
    expect(antes).not.toBeNull()

    // Mientras se busca «fo» siguen a la vista los resultados de «foo», en el mismo lugar.
    await win.locator(INPUT).fill('fo')
    await expect(pending).toBeVisible()
    await expect(pending).toHaveText('Buscando…')
    expect(await win.locator(FILE).first().boundingBox()).toEqual(antes)

    await expect(pending).toHaveCount(0, slow)
    expect(await win.locator(FILE).first().boundingBox()).toEqual(antes)
  } finally {
    await closeApp(app)
  }
})

test('al cambiar de proyecto, el campo se queda y los resultados son del nuevo', async () => {
  const { app, win, home } = await launchApp()
  try {
    makeProject(home, 'uno')
    const dos = join(home, 'proyectos', 'dos')
    mkdirSync(dos, { recursive: true })
    execFileSync('git', ['init', '-q', dos])
    writeFileSync(join(dos, 'solo-dos.txt'), 'un foo aquí\n')
    await openSearch(win, 'uno')
    await win.locator(INPUT).fill('foo')
    await expect(file(win, 'src/a.ts')).toBeVisible(slow)

    await clickMenu(app, 'new-console')
    await typeInConsole(win, 'cd ~/proyectos/dos\n')
    // cd + pausa de la tecla + reintento caben holgados en el plazo largo.
    await expect(file(win, 'solo-dos.txt')).toContainText('(1)', slow)
    await expect(file(win, 'src/a.ts')).toHaveCount(0)
    await expect(win.locator(INPUT)).toHaveValue('foo')
  } finally {
    await closeApp(app)
  }
})

test('un clic en la segunda coincidencia de una línea selecciona la segunda', async () => {
  const { app, win, home } = await launchApp()
  try {
    makeProject(home, 'demo')
    await openSearch(win, 'demo')
    await win.locator(INPUT).fill('foo')
    await expect(file(win, 'src/a.ts')).toContainText('(2)', slow)

    // La línea es «Foo foo»: la segunda coincidencia es la minúscula, en las columnas 4–7.
    await file(win, 'src/a.ts').locator(`${MATCH}[data-line="1"] mark`).nth(1).click()
    await expect(win.locator(`${EDITOR} .cm-content`)).toBeFocused()
    await expect(win.getByTestId('statusbar-cursor')).toHaveText('Ln 1, Col 8')
    expect(await win.evaluate(() => window.getSelection()?.toString() ?? '')).toBe('foo')
  } finally {
    await closeApp(app)
  }
})

test('plegar y desplegar un archivo, y el pliegue se conserva al repetir la búsqueda', async () => {
  const { app, win, home } = await launchApp()
  try {
    makeProject(home, 'demo')
    await openSearch(win, 'demo')
    await win.locator(INPUT).fill('foo')
    await expect(file(win, 'src/a.ts')).toContainText('src/a.ts (2)', slow)

    const head = file(win, 'src/a.ts').locator('button').first()
    await head.click()
    await expect(head).toHaveAttribute('aria-expanded', 'false')
    await expect(file(win, 'src/a.ts').locator(MATCH)).toHaveCount(0)
    // El otro archivo sigue desplegado.
    await expect(file(win, 'notas.md').locator(MATCH)).toHaveCount(1)

    // Repetir la búsqueda (con Aa) trae resultado nuevo y el archivo sigue plegado.
    await win.getByTestId('search-case').click()
    await expect(file(win, 'src/a.ts')).toContainText('src/a.ts (1)')
    await expect(head).toHaveAttribute('aria-expanded', 'false')
    await expect(file(win, 'src/a.ts').locator(MATCH)).toHaveCount(0)

    await head.click()
    await expect(head).toHaveAttribute('aria-expanded', 'true')
    await expect(file(win, 'src/a.ts').locator(MATCH)).toHaveCount(1)
  } finally {
    await closeApp(app)
  }
})

test('el contenido que parece HTML se ve como texto: no se crea ningún elemento ni se ejecuta', async () => {
  const { app, win, home } = await launchApp()
  const dialogos: string[] = []
  win.on('dialog', (d) => {
    dialogos.push(d.message())
    void d.dismiss()
  })
  try {
    const dir = makeProject(home, 'demo')
    writeFileSync(join(dir, 'html.txt'), '<img src=x onerror=alert(1)>\n')
    await openSearch(win, 'demo')
    await win.locator(INPUT).fill('onerror')
    await expect(file(win, 'html.txt')).toContainText('(1)', slow)
    await expect(file(win, 'html.txt').locator(MATCH)).toContainText('<img src=x onerror=alert(1)>')
    await expect(file(win, 'html.txt').locator('img')).toHaveCount(0)
    await expect(file(win, 'html.txt').locator('mark')).toHaveText('onerror')
    expect(dialogos).toEqual([])
  } finally {
    await closeApp(app)
  }
})

test('un ⇧⌘F que nadie atendió (el panel sin proyecto) no roba el foco cuando el campo aparece después', async () => {
  const { app, win, home } = await launchApp()
  try {
    makeProject(home, 'demo')
    // La consola está en la carpeta personal: el panel abre la búsqueda pero no tiene proyecto, y el pedido de foco queda sin atender.
    await clickMenu(app, 'global-search')
    await expect(win.getByRole('tab', { name: 'Búsqueda' })).toHaveAttribute('aria-selected', 'true')
    await expect(win.locator(INPUT)).toHaveCount(0)
    // El pedido envejece: pasa el plazo en que se atiende (1,5 s).
    await win.waitForTimeout(2000)

    await typeInConsole(win, 'cd ~/proyectos/demo\n')
    await expect(win.locator(INPUT)).toBeVisible({ timeout: 15_000 })
    await expect(win.locator(INPUT)).not.toBeFocused()
  } finally {
    await closeApp(app)
  }
})
