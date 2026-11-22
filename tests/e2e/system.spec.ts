import { test, expect } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { closeApp, launchApp } from './helpers'

function pgrep(pattern: string): boolean {
  try {
    return execFileSync('/usr/bin/pgrep', ['-f', pattern], { encoding: 'utf8' }).trim().length > 0
  } catch {
    return false // pgrep sale con 1 si no encuentra nada
  }
}

test('la vista Sistema enciende un servicio y el interruptor lanza y mata el caffeinate propio', async () => {
  const tmp = realpathSync(mkdtempSync(join(tmpdir(), 'termia-sys-')))
  const flag = join(tmp, 'on')
  const { app, win } = await launchApp({
    prepare: ({ userData }) => {
      const config = {
        servicios: [{ nombre: 'Falso', estado: ['/bin/test', '-f', flag], encender: ['/usr/bin/touch', flag], apagar: ['/bin/rm', '-f', flag] }]
      }
      writeFileSync(join(userData, 'config.json'), JSON.stringify(config))
    }
  })
  await win.getByRole('button', { name: 'Sistema' }).click()
  const view = win.locator('[data-testid="view-system"]')
  await expect(view).toBeVisible()

  const service = view.locator('[data-testid="service"]')
  await expect(service).toContainText('Falso')
  await expect(service).toContainText('Apagado')
  await service.getByRole('button', { name: 'Encender' }).click()
  await expect(service).toContainText('Encendido')

  const pid = app.process().pid
  const pattern = `caffeinate -dims -w ${pid}`
  const toggle = view.locator('[data-testid="awake-toggle"]')
  await expect(toggle).toHaveAttribute('aria-checked', 'false')
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-checked', 'true')
  await expect.poll(() => pgrep(pattern)).toBe(true)
  // El caffeinate propio aparece en la lista, sin botón para terminarlo.
  await expect(view.locator('[data-testid="holder"]').filter({ hasText: 'de TermIA' })).toBeVisible()
  await expect(view.locator('[data-testid="holder"]').filter({ hasText: 'de TermIA' }).getByRole('button')).toHaveCount(0)

  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-checked', 'false')
  await expect.poll(() => pgrep(pattern)).toBe(false)
  await closeApp(app)
})

test('sin servicios, la vista explica dónde se configuran', async () => {
  const { app, win, userData } = await launchApp()
  await win.getByRole('button', { name: 'Sistema' }).click()
  const hint = win.locator('[data-testid="no-services"]')
  await expect(hint).toContainText('config.json')
  await expect(hint).toContainText(userData)
  await closeApp(app)
})
