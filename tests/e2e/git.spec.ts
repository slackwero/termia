import { test, expect } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { closeApp, launchApp, typeInConsole } from './helpers'

const git = '[data-testid="statusbar-git"]'
const changes = '[data-testid="statusbar-changes"]'
const last = '[data-testid="statusbar-last"]'

// Un repo con un commit y un archivo sin seguimiento. El HOME de la prueba no
// tiene configuración global de git: la identidad va en el repo.
function prepareRepo({ home }: { home: string }): void {
  const dir = join(home, 'proyectos', 'demo')
  mkdirSync(dir, { recursive: true })
  const run = (...args: string[]): void => void execFileSync('git', ['-C', dir, ...args], { stdio: 'ignore' })
  run('init', '-q', '-b', 'main')
  run('config', 'user.email', 'prueba@example.com')
  run('config', 'user.name', 'Prueba')
  writeFileSync(join(dir, 'a.txt'), 'a\n')
  run('add', '-A')
  run('commit', '-qm', 'inicial')
  writeFileSync(join(dir, 'b.txt'), 'b\n')
}

test('la barra de estado muestra la rama, los cambios y el último comando', async () => {
  const { app, win } = await launchApp({ prepare: prepareRepo })
  await typeInConsole(win, 'cd ~/proyectos/demo\n')
  await expect(win.locator(git)).toContainText('⎇ main')
  await expect(win.locator(changes)).toContainText('1')
  await expect(win.locator('[data-testid="statusbar-cwd"]')).toContainText('~/proyectos/demo')
  await expect(win.locator('[data-testid="tab"][data-active="true"] .tab__label')).toHaveAttribute('title', /⎇ main/)

  await typeInConsole(win, 'git add -A && git commit -qm x\n')
  await expect(win.locator(changes)).toHaveCount(0)

  await typeInConsole(win, 'false\n')
  await expect(win.locator(last)).toContainText('✗ 1')
  await closeApp(app)
})

test('al salir del repositorio la barra deja de mostrar git', async () => {
  const { app, win } = await launchApp({ prepare: prepareRepo })
  await typeInConsole(win, 'cd ~/proyectos/demo\n')
  await expect(win.locator(git)).toContainText('⎇ main')
  await typeInConsole(win, 'cd ~\n')
  await expect(win.locator(git)).toHaveCount(0)
  await closeApp(app)
})
