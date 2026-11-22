import { test, expect } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { ACTIVE_ROWS, closeApp, launchApp, typeInConsole } from './helpers'

// Un repo en <home>/proj con un commit, la rama fix/ci y, si se pide, la remota.
function prepareRepo(remote: boolean) {
  return ({ home }: { home: string }): void => {
    const dir = join(home, 'proj')
    mkdirSync(dir)
    const run = (...args: string[]): void => void execFileSync('git', ['-C', dir, ...args], { stdio: 'ignore' })
    run('init', '-q', '-b', 'main')
    run('config', 'user.email', 'prueba@example.com')
    run('config', 'user.name', 'Prueba')
    if (remote) run('remote', 'add', 'origin', 'git@github.com:ejemplo/proj.git')
    writeFileSync(join(dir, 'a.txt'), 'a\n')
    run('add', '-A')
    run('commit', '-qm', 'inicial')
    run('checkout', '-q', '-b', 'fix/ci')
  }
}

test('la vista Merge requests muestra el PR de la rama, su pipeline fallido y los abiertos', async () => {
  const { app, win } = await launchApp({
    prepare: prepareRepo(true),
    env: { TERMIA_GH_BIN: resolve(__dirname, 'fixtures/fake-gh.sh') }
  })
  await expect(win.locator(ACTIVE_ROWS)).toBeVisible()
  await typeInConsole(win, 'cd ~/proj\n')
  await expect(win.locator('[data-testid="statusbar-git"]')).toContainText('fix/ci')

  await win.getByRole('button', { name: 'Merge requests' }).click()
  const view = win.locator('[data-testid="view-mrs"]')
  await expect(view).toContainText('ESTA RAMA')
  await expect(view.locator('[data-testid="mr-current"]')).toContainText('Arreglar la integración continua')
  await expect(win.locator('[data-testid="mr-pipeline"]')).toContainText('Falló')
  const chip = win.locator('[data-testid="mr-chip"]')
  await expect(chip).toHaveAttribute('data-state', 'failed')
  await expect(chip).toHaveClass(/mr-chip--failed/)
  // El chip se pinta con --fail (rojo), no con el gris por omisión.
  const colors = await win.evaluate(() => ({
    chip: getComputedStyle(document.querySelector('[data-testid="mr-chip"]')!).backgroundColor,
    fail: (() => {
      const probe = document.createElement('i')
      probe.style.background = 'var(--fail)'
      document.body.appendChild(probe)
      const c = getComputedStyle(probe).backgroundColor
      probe.remove()
      return c
    })()
  }))
  expect(colors.chip).toBe(colors.fail)
  await expect(win.locator('[data-testid="mr-job"]')).toContainText('test · npm test')
  await expect(view).toContainText('ABIERTOS')
  await expect(view.locator('[data-testid="mr"]')).toHaveCount(2)
  await closeApp(app)
})

test('sin remota, la vista dice que el repo no tiene origin', async () => {
  const { app, win } = await launchApp({ prepare: prepareRepo(false) })
  await expect(win.locator(ACTIVE_ROWS)).toBeVisible()
  await typeInConsole(win, 'cd ~/proj\n')
  await expect(win.locator('[data-testid="statusbar-git"]')).toContainText('fix/ci')
  await win.getByRole('button', { name: 'Merge requests' }).click()
  await expect(win.locator('[data-testid="view-mrs"]')).toContainText('no tiene un remoto «origin»')
  await closeApp(app)
})
