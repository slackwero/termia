import { test, expect } from '@playwright/test'
import { existsSync, readFileSync, writeFileSync, mkdtempSync, realpathSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { closeApp, launchApp } from './helpers'

const SCRIPT = resolve(__dirname, 'fixtures/fake-router.sh')

function listen(): Promise<Server> {
  return new Promise((ok) => {
    const server = createServer((_req, res) => res.end('ok'))
    server.listen(0, '127.0.0.1', () => ok(server))
  })
}

test('la vista Puertos lista el puerto, lee las reglas y abre y cierra con confirmación', async () => {
  const server = await listen()
  const port = (server.address() as AddressInfo).port
  const tmp = realpathSync(mkdtempSync(join(tmpdir(), 'termia-ports-')))
  const log = join(tmp, 'router.log')
  const { app, win } = await launchApp({
    prepare: ({ userData }) => {
      const reenvio = {
        listar: [SCRIPT, 'listar', log],
        abrir: [SCRIPT, 'abrir', log, '{puerto}'],
        cerrar: [SCRIPT, 'cerrar', log, '{puerto}']
      }
      writeFileSync(join(userData, 'config.json'), JSON.stringify({ puertos: { reenvio } }))
    }
  })
  await win.getByRole('button', { name: 'Puertos' }).click()
  const view = win.locator('[data-testid="view-ports"]')
  await expect(view).toBeVisible()

  const row = view.locator('[data-testid="port"]').filter({ hasText: String(port) })
  await expect(row).toContainText('solo esta Mac')

  await view.getByRole('button', { name: 'Leer reglas' }).click()
  const rules = view.locator('[data-testid="router-rule"]')
  await expect(rules).toHaveCount(2)
  const protectedRule = rules.filter({ hasText: 'SISTEMA_X' })
  const devRule = rules.filter({ hasText: 'dev-9999' })
  await expect(protectedRule.getByRole('button', { name: 'Cerrar' })).toHaveCount(0)
  await expect(devRule.getByRole('button', { name: 'Cerrar' })).toHaveCount(1)

  // Abrir en el router: antes de confirmar no pasa nada.
  await row.getByRole('button', { name: 'Abrir en el router' }).click()
  const dialog = win.locator('dialog.confirm')
  await expect(dialog).toContainText('expone el puerto')
  await expect(dialog).toContainText('solo esta Mac')
  expect(existsSync(log)).toBe(false)
  await dialog.getByRole('button', { name: 'Abrir en el router' }).click()
  await expect.poll(() => (existsSync(log) ? readFileSync(log, 'utf8') : '')).toContain(`open ${port}`)

  await devRule.getByRole('button', { name: 'Cerrar' }).click()
  await win.locator('dialog.confirm').getByRole('button', { name: 'Cerrar' }).click()
  await expect.poll(() => readFileSync(log, 'utf8')).toContain('close 9999')

  server.close()
  await closeApp(app)
})
