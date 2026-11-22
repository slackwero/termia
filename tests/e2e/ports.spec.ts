import { test, expect } from '@playwright/test'
import { chmodSync, constants, copyFileSync, existsSync, readFileSync, writeFileSync, mkdtempSync, realpathSync } from 'node:fs'
import { connect, createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { closeApp, launchApp, typeInConsole } from './helpers'

const SCRIPT = resolve(__dirname, 'fixtures/fake-router.sh')
const FAKE_DOCKER = resolve(__dirname, 'fixtures/fake-docker.sh')

// Un puerto libre: se pide uno al sistema y se suelta.
function freePort(): Promise<number> {
  return new Promise((ok) => {
    const server = createServer()
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as { port: number }
      server.close(() => ok(port))
    })
  })
}

// Espera a que algo acepte conexiones en el puerto: la vista refresca cada 5 s y,
// si el servidor tarda en levantarse, la fila llegaría tarde.
async function waitForListening(port: number): Promise<void> {
  await expect
    .poll(
      () =>
        new Promise<boolean>((ok) => {
          const socket = connect(port, '127.0.0.1')
          socket.once('connect', () => (socket.destroy(), ok(true)))
          socket.once('error', () => ok(false))
        }),
      { timeout: 15_000 }
    )
    .toBe(true)
}

test('Puertos: el router arriba, lo tuyo con su acción y abrir un puerto con confirmación', async () => {
  const port = await freePort()
  const tmp = realpathSync(mkdtempSync(join(tmpdir(), 'termia-ports-')))
  const log = join(tmp, 'router.log')
  const { app, win } = await launchApp({
    env: { TERMIA_DOCKER_BIN: FAKE_DOCKER, TERMIA_LOCAL_ADDRESSES: '192.0.2.5' },
    prepare: ({ userData }) => {
      const reenvio = {
        listar: [SCRIPT, 'listar', log],
        abrir: [SCRIPT, 'abrir', log, '{puerto}'],
        cerrar: [SCRIPT, 'cerrar', log, '{puerto}']
      }
      writeFileSync(join(userData, 'config.json'), JSON.stringify({ puertos: { reenvio } }))
    }
  })
  await typeInConsole(win, `node -e "require('http').createServer((q,s)=>s.end('ok')).listen(${port},'127.0.0.1')"\n`)
  await waitForListening(port)
  await win.getByRole('button', { name: 'Puertos' }).click()
  const view = win.locator('[data-testid="view-ports"]')
  await expect(view).toBeVisible()

  // El router se lee solo al abrir la vista.
  const rules = view.locator('[data-testid="router-rule"]')
  await expect(rules).toHaveCount(2)
  const devRule = rules.filter({ hasText: 'dev-9999' })
  const protectedRule = rules.filter({ hasText: 'SISTEMA_X' })
  await expect(devRule).toContainText('esta Mac')
  await expect(devRule.getByRole('button', { name: 'Cerrar' })).toHaveCount(1)
  await expect(protectedRule).toContainText('otro equipo')
  await expect(protectedRule.getByRole('button', { name: 'Cerrar' })).toHaveCount(0)
  await expect(view).toContainText('Reglas leídas hace un momento')

  // Una línea a todo el ancho separa el router (internet) de lo que escucha en esta Mac.
  const router = view.locator('[data-testid="ports-section-router"]')
  const line = await router.evaluate((el) => {
    const cs = getComputedStyle(el)
    return { style: cs.borderBottomStyle, width: el.getBoundingClientRect().width }
  })
  expect(line.style).toBe('solid')
  const sidebarWidth = await win.locator('[data-testid="sidebar"]').evaluate((el) => el.clientWidth)
  expect(line.width).toBe(sidebarWidth)

  // Lo lanzado desde una consola es tuyo, con su consola y Terminar.
  const row = view.locator('[data-testid="ports-section-tuyo"] [data-testid="port"]').filter({ hasText: String(port) })
  await expect(row).toContainText('solo esta Mac')
  await expect(row.locator('[data-testid="port-console"]')).toBeVisible()
  await expect(row.getByRole('button', { name: 'Terminar' })).toBeVisible()

  // Apps y macOS empiezan plegadas.
  for (const group of ['app', 'sistema']) {
    const toggle = view.locator(`[data-testid="ports-section-${group}"] .ports__toggle`)
    if ((await toggle.count()) > 0) await expect(toggle).toHaveAttribute('aria-expanded', 'false')
  }

  // Un puerto cubierto por una regla protegida no llega a la confirmación.
  const input = view.getByLabel('Abrir un puerto')
  await input.fill('7547')
  await view.getByRole('button', { name: 'Abrir', exact: true }).click()
  await expect(view.locator('[data-testid="router-blocked"]')).toBeVisible()
  await expect(win.locator('dialog.confirm')).toHaveCount(0)
  expect(existsSync(log)).toBe(false)

  // Abrir el puerto propio: confirmación con lo que escucha y, al final, la URL para copiar.
  await input.fill(String(port))
  await view.getByRole('button', { name: 'Abrir', exact: true }).click()
  const dialog = win.locator('dialog.confirm')
  await expect(dialog).toContainText(`expone el puerto ${port}`)
  await expect(dialog).toContainText('solo en esta Mac')
  await dialog.getByRole('button', { name: 'Abrir', exact: true }).click()
  await expect.poll(() => (existsSync(log) ? readFileSync(log, 'utf8') : '')).toContain(`open ${port}`)
  await expect(view.getByRole('button', { name: 'Copiar URL' })).toBeVisible()

  // Salir de la vista y volver no pierde la salida de Abrir ni su «Copiar URL».
  await win.getByRole('button', { name: 'Sistema' }).click()
  await expect(view).toHaveCount(0)
  await win.getByRole('button', { name: 'Puertos' }).click()
  await expect(win.locator('[data-testid="router-output"]')).toContainText(`puerto ${port} abierto`)
  await expect(win.getByRole('button', { name: 'Copiar URL' })).toBeVisible()

  await devRule.getByRole('button', { name: 'Cerrar' }).click()
  await win.locator('dialog.confirm').getByRole('button', { name: 'Cerrar' }).click()
  await expect.poll(() => readFileSync(log, 'utf8')).toContain('close 9999')

  // Terminar el servidor lo saca de la lista.
  await row.getByRole('button', { name: 'Terminar' }).click()
  await win.locator('dialog.confirm').getByRole('button', { name: 'Terminar' }).click()
  await expect(row).toHaveCount(0)

  await closeApp(app)
})

test('Puertos: un contenedor de Docker se detiene con confirmación y su backend nunca se termina', async () => {
  const port = await freePort()
  const tmp = realpathSync(mkdtempSync(join(tmpdir(), 'termia-docker-')))
  const log = join(tmp, 'docker.log')
  const stopped = join(tmp, 'stopped')
  // Un docker falso que publica `port` mientras nadie lo haya detenido.
  const dockerBin = join(tmp, 'docker.sh')
  writeFileSync(
    dockerBin,
    [
      '#!/bin/sh',
      'case "$1" in',
      `  ps) [ -e "${stopped}" ] || printf 'fake-db\\tmysql:8.0\\t127.0.0.1:${port}->3306/tcp\\n' ;;`,
      `  stop) echo "stop $2" >> "${log}"; : > "${stopped}" ;;`,
      'esac',
      ''
    ].join('\n'),
    { mode: 0o755 }
  )
  // El puerto lo abre un programa que se llama como el backend de Docker, lanzado
  // desde una consola de TermIA: aun así no se debe poder terminar.
  const backend = join(tmp, 'com.docker.backend')
  copyFileSync(process.execPath, backend, constants.COPYFILE_FICLONE)
  chmodSync(backend, 0o755)

  const { app, win } = await launchApp({ env: { TERMIA_DOCKER_BIN: dockerBin } })
  await typeInConsole(
    win,
    `"${backend}" -e "require('http').createServer((q,s)=>s.end('ok')).listen(${port},'127.0.0.1')"\n`
  )
  await waitForListening(port)
  await win.getByRole('button', { name: 'Puertos' }).click()
  const view = win.locator('[data-testid="view-ports"]')
  const row = view.locator('[data-testid="ports-section-tuyo"] [data-testid="port"]').filter({ hasText: String(port) })
  await expect(row).toContainText('mysql:8.0')
  await expect(row.getByRole('button', { name: 'Terminar' })).toHaveCount(0)

  // Cancelar no detiene nada.
  await row.getByRole('button', { name: 'Detener' }).click()
  const dialog = win.locator('dialog.confirm')
  await expect(dialog).toContainText('¿Detener el contenedor fake-db (mysql:8.0)?')
  await dialog.getByRole('button', { name: 'Cancelar' }).click()
  expect(existsSync(log)).toBe(false)

  await row.getByRole('button', { name: 'Detener' }).click()
  await win.locator('dialog.confirm').getByRole('button', { name: 'Detener', exact: true }).click()
  await expect.poll(() => (existsSync(log) ? readFileSync(log, 'utf8') : '')).toBe('stop fake-db\n')
  // Sin contenedor, el puerto deja Tuyos y el backend queda en Apps sin acción.
  await expect(row).toHaveCount(0)
  await expect(view.locator('[data-testid="action-error"]')).toHaveCount(0)

  await closeApp(app)
})
