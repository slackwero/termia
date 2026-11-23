import { test, expect, type Page } from '@playwright/test'
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { clickMenu, closeApp, launchApp, typeInConsole } from './helpers'

// Lo que el editor dice cuando el disco no deja leer o escribir un archivo.

const ROW = '[data-testid="explorer-row"]'
const EDITOR_TABS = '[data-testid="tab"][data-kind="editor"]'
const EDITOR = '[data-testid="editor"][data-active="true"]'

const row = (win: Page, rel: string) => win.locator(`${ROW}[data-rel="${rel}"]`)

// Un proyecto temporal dentro de la carpeta personal de la prueba, abierto en el explorador.
async function openProject(win: Page, home: string): Promise<string> {
  const dir = join(home, 'proyectos', 'permisos')
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'cerrado.txt'), 'nadie lo lee\n')
  chmodSync(join(dir, 'cerrado.txt'), 0o000)
  writeFileSync(join(dir, 'fijo.txt'), 'no se toca\n')
  chmodSync(join(dir, 'fijo.txt'), 0o444)
  await typeInConsole(win, 'cd ~/proyectos/permisos\n')
  await win.getByTestId('toggle-tools').click()
  await expect(row(win, '')).toContainText('permisos')
  return dir
}

async function openFile(win: Page, rel: string): Promise<void> {
  await row(win, rel).click()
  await expect(win.locator(EDITOR_TABS).filter({ hasText: rel }).first()).toHaveAttribute('data-active', 'true')
}

test('un archivo sin permiso de lectura dice que no se pudo leer y ofrece Mostrar en Finder', async () => {
  const { app, win, home } = await launchApp()
  let dir = ''
  try {
    dir = await openProject(win, home)
    await app.evaluate(({ shell }) => {
      const revealed: string[] = []
      ;(globalThis as unknown as { __revealed: string[] }).__revealed = revealed
      shell.showItemInFolder = (p: string) => {
        revealed.push(p)
      }
    })
    await openFile(win, 'cerrado.txt')
    const editor = win.locator(EDITOR)
    await expect(editor).toHaveAttribute('data-state', 'unreadable')
    await expect(editor).toContainText('No se pudo leer el archivo.')
    await expect(editor.locator('.cm-editor')).toHaveCount(0)
    await editor.getByRole('button', { name: 'Mostrar en Finder' }).click()
    await expect
      .poll(() => app.evaluate(() => (globalThis as unknown as { __revealed: string[] }).__revealed))
      .toEqual([join(dir, 'cerrado.txt')])
  } finally {
    if (dir) chmodSync(join(dir, 'cerrado.txt'), 0o644)
    await closeApp(app)
  }
})

test('guardar un archivo de solo lectura avisa en la franja del editor y no lo reemplaza', async () => {
  const { app, win, home } = await launchApp()
  let dir = ''
  try {
    dir = await openProject(win, home)
    await openFile(win, 'fijo.txt')
    await expect(win.locator(`${EDITOR} .cm-line`).first()).toHaveText('no se toca')
    await win.locator(`${EDITOR} .cm-content`).click()
    await win.keyboard.press('Meta+ArrowUp')
    await win.keyboard.type('cambio ')
    await clickMenu(app, 'save')
    await expect(win.locator(`${EDITOR} [data-testid="editor-notice"]`)).toHaveText('El archivo es de solo lectura.')
    // Lo escrito sigue sin guardar y el disco, igual.
    await expect(win.locator(EDITOR_TABS)).toHaveAttribute('data-dirty', 'true')
    expect(readFileSync(join(dir, 'fijo.txt'), 'utf8')).toBe('no se toca\n')
  } finally {
    if (dir) chmodSync(join(dir, 'fijo.txt'), 0o644)
    await closeApp(app)
  }
})
