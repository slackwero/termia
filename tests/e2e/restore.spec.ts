import { test, expect, type ElectronApplication, type Page } from '@playwright/test'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { ACTIVE_ROWS, clickMenu, closeApp, launchApp, quitApp, typeInConsole } from './helpers'

// Reabrir las consolas: al volver a abrir TermIA vuelven las pestañas de la
// última vez y, donde corría Claude, la consola escribe `claude --resume`.
const tabs = '[data-testid="tab"]'
const activeTab = '[data-testid="tab"][data-active="true"]'
const CONSOLE_TABS = '[data-testid="tab"][data-kind="console"]'
const EDITOR_TABS = '[data-testid="tab"][data-kind="editor"]'
const items = '[data-testid="view-consoles"] li'
const SID = '11111111-2222-4333-8444-555555555555'
const FAKE_CLAUDE = resolve(__dirname, 'fixtures/fake-claude-session.sh')

type Dirs = { home: string; userData: string }

// El `claude` de las consolas es una función que llama al falso: nunca el real.
function withFakeClaude(home: string): void {
  writeFileSync(join(home, '.zshrc'), `claude() { "${FAKE_CLAUDE}" "$@"; }\n`)
}

async function showConsoles(win: Page): Promise<void> {
  await win.getByRole('button', { name: 'Consolas', exact: true }).click()
  await expect(win.locator('[data-testid="view-consoles"]')).toBeVisible()
}

async function consoleMenu(win: Page, text: string, item: string): Promise<void> {
  const row = win.locator(items).filter({ hasText: text }).first()
  await row.hover()
  await row.getByRole('button', { name: /^Opciones de la consola/ }).click()
  await win.getByRole('menuitem', { name: item }).click()
}

async function setSwitch(app: ElectronApplication, win: Page, key: string, on: boolean): Promise<void> {
  await clickMenu(app, 'settings')
  const sw = win.locator(`[data-testid="setting"][data-key="${key}"]`).getByTestId('setting-control').getByRole('switch')
  if ((await sw.getAttribute('aria-checked')) !== String(on)) await sw.click()
  await expect(sw).toHaveAttribute('aria-checked', String(on))
}

// Abre Claude (el falso) en la carpeta con espacio y eñe, y espera su archivo de sesión.
async function startClaude(win: Page, home: string): Promise<void> {
  await typeInConsole(win, 'cd ~/"Mis cosas"/a*\n')
  await expect(win.locator(activeTab)).toContainText('año')
  await typeInConsole(win, 'claude\n')
  await expect
    .poll(() => (existsSync(join(home, '.claude', 'sessions')) ? readdirSync(join(home, '.claude', 'sessions')).length : 0))
    .toBe(1)
}

function claudeArgs(home: string): string {
  try {
    return readFileSync(join(home, 'claude-args.txt'), 'utf8')
  } catch {
    return ''
  }
}

test('vuelven las pestañas en su orden, con nombre, fijada, archivo y la activa', async () => {
  const first = await launchApp({
    prepare: ({ home }) => {
      mkdirSync(join(home, 'uno'))
      mkdirSync(join(home, 'dos'))
      writeFileSync(join(home, 'dos', 'notas.txt'), 'hola\n')
    }
  })
  const dirs: Dirs = { home: first.home, userData: first.userData }
  const { app, win } = first
  try {
    await expect(win.locator(activeTab)).toContainText('zsh')
    await typeInConsole(win, 'cd ~/uno\n')
    await expect(win.locator(activeTab)).toContainText('uno')
    await clickMenu(app, 'new-console')
    await expect(win.locator(tabs)).toHaveCount(2)
    await typeInConsole(win, 'cd ~/dos\n')
    await expect(win.locator(activeTab)).toContainText('dos')
    await showConsoles(win)
    await consoleMenu(win, 'uno', 'Renombrar pestaña')
    const input = win.getByRole('textbox', { name: 'Nombre de la consola' })
    await input.fill('api')
    await input.press('Enter')
    await expect(win.locator(tabs).first()).toContainText('api')
    await consoleMenu(win, 'api', 'Fijar pestaña')
    await expect(win.locator(tabs).first().getByTestId('pin')).toBeVisible()
    await win.locator(CONSOLE_TABS).filter({ hasText: 'dos' }).locator('.tab__label').click()
    await win.getByTestId('toggle-tools').click()
    await win.locator('[data-testid="explorer-row"][data-rel="notas.txt"]').click()
    await expect(win.locator(EDITOR_TABS)).toContainText('notas.txt')
    await win.locator(CONSOLE_TABS).filter({ hasText: 'dos' }).locator('.tab__label').click()
    await expect(win.locator(activeTab)).toContainText('dos')
    await quitApp(app)
  } catch (err) {
    await closeApp(app)
    throw err
  }

  const again = await launchApp({ dirs })
  try {
    await expect(again.win.locator(tabs)).toHaveCount(3)
    await expect(again.win.locator(tabs).nth(0)).toContainText('api')
    await expect(again.win.locator(tabs).nth(0).getByTestId('pin')).toBeVisible()
    await expect(again.win.locator(tabs).nth(1)).toContainText('dos')
    await expect(again.win.locator(tabs).nth(2)).toContainText('notas.txt')
    await expect(again.win.locator(activeTab)).toHaveAttribute('data-kind', 'console')
    await expect(again.win.locator(activeTab)).toContainText('dos')
  } finally {
    await closeApp(again.app)
  }
})

test('donde corría Claude, la consola vuelve con claude --resume en la carpeta de la sesión', async () => {
  const first = await launchApp({
    prepare: ({ home }) => {
      mkdirSync(join(home, 'Mis cosas', 'año'), { recursive: true })
      withFakeClaude(home)
    }
  })
  const dirs: Dirs = { home: first.home, userData: first.userData }
  try {
    await expect(first.win.locator(activeTab)).toContainText('zsh')
    await startClaude(first.win, first.home)
    await quitApp(first.app)
  } catch (err) {
    await closeApp(first.app)
    throw err
  }

  const again = await launchApp({ dirs })
  try {
    await expect(again.win.locator(ACTIVE_ROWS)).toContainText(`claude --resume ${SID}`)
    await expect(again.win.locator(activeTab)).toContainText('año')
    await expect.poll(() => claudeArgs(dirs.home)).toContain(`--resume ${SID}`)
  } finally {
    await closeApp(again.app)
  }
})

test('con «Retomar las sesiones de Claude» apagado, la consola vuelve sin claude --resume', async () => {
  const first = await launchApp({
    prepare: ({ home }) => {
      mkdirSync(join(home, 'Mis cosas', 'año'), { recursive: true })
      withFakeClaude(home)
    }
  })
  const dirs: Dirs = { home: first.home, userData: first.userData }
  try {
    await expect(first.win.locator(activeTab)).toContainText('zsh')
    await startClaude(first.win, first.home)
    await setSwitch(first.app, first.win, 'resumeClaude', false)
    await first.win.locator(CONSOLE_TABS).first().locator('.tab__label').click()
    await quitApp(first.app)
  } catch (err) {
    await closeApp(first.app)
    throw err
  }

  const again = await launchApp({ dirs })
  try {
    await again.win.locator(CONSOLE_TABS).first().locator('.tab__label').click()
    await expect(again.win.locator(activeTab)).toContainText('año')
    await typeInConsole(again.win, 'echo listo-$((2+2))\n')
    await expect(again.win.locator(ACTIVE_ROWS)).toContainText('listo-4')
    await expect(again.win.locator(ACTIVE_ROWS)).not.toContainText('claude --resume')
    expect(claudeArgs(dirs.home)).not.toContain('--resume')
  } finally {
    await closeApp(again.app)
  }
})

test('con «Reabrir las consolas» apagado, arranca con una consola en ~ y no queda nada guardado', async () => {
  const first = await launchApp({ prepare: ({ home }) => mkdirSync(join(home, 'uno')) })
  const dirs: Dirs = { home: first.home, userData: first.userData }
  try {
    await expect(first.win.locator(activeTab)).toContainText('zsh')
    await typeInConsole(first.win, 'cd ~/uno\n')
    await expect(first.win.locator(activeTab)).toContainText('uno')
    await setSwitch(first.app, first.win, 'reopenConsoles', false)
    await quitApp(first.app)
  } catch (err) {
    await closeApp(first.app)
    throw err
  }
  expect(existsSync(join(dirs.userData, 'consolas.json'))).toBe(false)

  const again = await launchApp({ dirs })
  try {
    await expect(again.win.locator(tabs)).toHaveCount(1)
    await expect(again.win.locator(activeTab)).toContainText('~ · zsh')
  } finally {
    await closeApp(again.app)
  }
})

test('una carpeta que ya no existe abre en ~ con el aviso', async () => {
  const first = await launchApp({ prepare: ({ home }) => mkdirSync(join(home, 'borrame')) })
  const dirs: Dirs = { home: first.home, userData: first.userData }
  try {
    await expect(first.win.locator(activeTab)).toContainText('zsh')
    await typeInConsole(first.win, 'cd ~/borrame\n')
    await expect(first.win.locator(activeTab)).toContainText('borrame')
    await quitApp(first.app)
  } catch (err) {
    await closeApp(first.app)
    throw err
  }
  rmSync(join(dirs.home, 'borrame'), { recursive: true })

  const again = await launchApp({ dirs })
  try {
    await expect(again.win.locator(activeTab)).toContainText('~ · zsh')
    await expect(again.win.locator(ACTIVE_ROWS)).toContainText('[La carpeta ~/borrame ya no existe')
  } finally {
    await closeApp(again.app)
  }
})

test('tras una caída de la interfaz vuelven las consolas', async () => {
  const { app, win } = await launchApp({
    prepare: ({ home }) => {
      mkdirSync(join(home, 'uno'))
      mkdirSync(join(home, 'dos'))
    }
  })
  try {
    await expect(win.locator(activeTab)).toContainText('zsh')
    await typeInConsole(win, 'cd ~/uno\n')
    await expect(win.locator(activeTab)).toContainText('uno')
    await clickMenu(app, 'new-console')
    // Sin esperar a la consola nueva, el `cd` podía caer antes de que existiera.
    await expect(win.locator(CONSOLE_TABS)).toHaveCount(2)
    await typeInConsole(win, 'cd ~/dos\n')
    await expect(win.locator(activeTab)).toContainText('dos')
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.webContents.forcefullyCrashRenderer())
    // La página de Playwright queda marcada como caída: se le pregunta a la ventana desde el proceso principal.
    await expect
      .poll(
        () =>
          app.evaluate(({ BrowserWindow }, selector) => {
            const w = BrowserWindow.getAllWindows()[0]
            if (!w || w.webContents.isCrashed()) return null
            return w.webContents.executeJavaScript(
              `Array.from(document.querySelectorAll(${JSON.stringify(selector)})).map((t) => t.textContent).join(' | ')`
            )
          }, CONSOLE_TABS),
        { timeout: 15_000 }
      )
      .toMatch(/uno.*\|.*dos/)
  } finally {
    await closeApp(app)
  }
})

test('cancelar el diálogo de salida no fija la foto: un ⌘Q posterior guarda lo último', async () => {
  const first = await launchApp({
    prepare: ({ home }) => {
      mkdirSync(join(home, 'uno'))
      mkdirSync(join(home, 'dos'))
    }
  })
  const dirs: Dirs = { home: first.home, userData: first.userData }
  const { app, win } = first
  try {
    await expect(win.locator(activeTab)).toContainText('zsh')
    await typeInConsole(win, 'cd ~/uno\n')
    await expect(win.locator(activeTab)).toContainText('uno')
    await typeInConsole(win, 'sleep 30\n')
    await expect(win.locator(activeTab)).toContainText('sleep 30')
    await app.evaluate(({ dialog }) => {
      ;(dialog as unknown as { showMessageBoxSync: () => number }).showMessageBoxSync = () => 1
    })
    await app.evaluate(({ app: electronApp }) => electronApp.quit())
    await win.waitForTimeout(300)
    await typeInConsole(win, '\x03')
    await typeInConsole(win, 'cd ~/dos\n')
    await expect(win.locator(activeTab)).toContainText('dos')
    await quitApp(app)
  } catch (err) {
    await closeApp(app)
    throw err
  }

  const again = await launchApp({ dirs })
  try {
    await expect(again.win.locator(tabs)).toHaveCount(1)
    await expect(again.win.locator(activeTab)).toContainText('dos')
  } finally {
    await closeApp(again.app)
  }
})
