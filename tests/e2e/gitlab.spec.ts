import { test, expect } from '@playwright/test'
import { mkdirSync, writeFileSync } from 'node:fs'
import { createServer as createHttpServer, type Server } from 'node:http'
import { createServer } from 'node:net'
import { join, resolve } from 'node:path'
import { closeApp, launchApp } from './helpers'

const FAKE_SECURITY = resolve(__dirname, 'fixtures/fake-security.sh')

function freePort(): Promise<number> {
  return new Promise((ok) => {
    const s = createServer()
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address() as { port: number }
      s.close(() => ok(port))
    })
  })
}

// Un GitLab falso: emite tokens y solo acepta el último de acceso que emitió.
async function fakeGitlab(): Promise<{ base: string; revoked: string[]; server: Server }> {
  let n = 0
  let current = ''
  const revoked: string[] = []
  const server = createHttpServer((req, res) => {
    let raw = ''
    req.on('data', (c) => (raw += c))
    req.on('end', () => {
      const send = (status: number, body: unknown): void => {
        res.writeHead(status, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify(body))
      }
      const url = new URL(req.url ?? '/', 'http://x')
      if (req.method === 'POST' && url.pathname === '/oauth/token') {
        n++
        current = `acceso-e2e-${n}-0123456789`
        return send(200, { access_token: current, refresh_token: `renovar-e2e-${n}-0123456789`, expires_in: 7200 })
      }
      if (req.method === 'POST' && url.pathname === '/oauth/revoke') {
        revoked.push(new URLSearchParams(raw).get('token') ?? '')
        return send(200, {})
      }
      const pat = req.headers['private-token'] === 'glpat-prueba-e2e-1234567890'
      if (!pat && req.headers.authorization !== `Bearer ${current}`) return send(401, { message: '401 Unauthorized' })
      if (url.pathname === '/api/v4/user') return send(200, { username: 'prueba' })
      if (url.pathname === '/api/v4/merge_requests') {
        return send(200, [
          {
            title: 'Actualizar las políticas',
            references: { full: 'grupo/proyecto!15' },
            web_url: 'https://gitlab.com/grupo/proyecto/-/merge_requests/15',
            updated_at: new Date().toISOString(),
            draft: true
          },
          {
            title: 'Arreglar la integración',
            references: { full: 'grupo/otro!3' },
            web_url: 'https://gitlab.com/grupo/otro/-/merge_requests/3',
            updated_at: new Date().toISOString(),
            has_conflicts: true
          }
        ])
      }
      send(404, {})
    })
  })
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', () => ok()))
  const { port } = server.address() as { port: number }
  return { base: `http://127.0.0.1:${port}`, revoked, server }
}

test('GitLab: conectar con OAuth, ver tus MRs, abrir uno y desconectar', async () => {
  const gitlab = await fakeGitlab()
  const callbackPort = await freePort()
  const { app, win } = await launchApp({
    env: {
      TERMIA_GITLAB_BASE: gitlab.base,
      TERMIA_GITLAB_CALLBACK_PORT: String(callbackPort),
      TERMIA_SECURITY_BIN: FAKE_SECURITY
    },
    prepare: ({ userData }) => {
      writeFileSync(join(userData, 'config.json'), JSON.stringify({ gitlab: { aplicacion: 'appprueba0123456789' } }))
    }
  })
  await app.evaluate(({ shell }) => {
    const opened: string[] = []
    ;(globalThis as unknown as { __opened: string[] }).__opened = opened
    shell.openExternal = async (url: string) => {
      opened.push(url)
    }
  })
  const opened = (): Promise<string[]> => app.evaluate(() => (globalThis as unknown as { __opened: string[] }).__opened)

  await win.getByRole('button', { name: 'GitLab' }).click()
  const view = win.locator('[data-testid="view-gitlab"]')
  await expect(view).toContainText('Conecta TermIA con tu cuenta de gitlab.com')

  await view.getByRole('button', { name: 'Conectar' }).click()
  await expect.poll(opened).toHaveLength(1)
  const authorize = new URL((await opened())[0]!)
  expect(authorize.origin + authorize.pathname).toBe(`${gitlab.base}/oauth/authorize`)
  expect(authorize.searchParams.get('client_id')).toBe('appprueba0123456789')
  expect(authorize.searchParams.get('scope')).toBe('read_api')
  expect(authorize.searchParams.get('code_challenge_method')).toBe('S256')
  await expect(view).toContainText('Autoriza a TermIA en la página de GitLab')

  // El "navegador" vuelve a TermIA con el código.
  const back = await fetch(
    `http://127.0.0.1:${callbackPort}/callback?code=c0d1g0&state=${encodeURIComponent(authorize.searchParams.get('state')!)}`
  )
  expect(await back.text()).toContain('TermIA quedó conectada')

  await expect(view).toContainText('GITLAB · @prueba')
  const rows = view.locator('[data-testid="gitlab-mr"]')
  await expect(rows).toHaveCount(2)
  await expect(rows.filter({ hasText: 'Actualizar las políticas' })).toContainText('Borrador')
  await expect(rows.filter({ hasText: 'Arreglar la integración' })).toContainText('Con conflictos')
  await expect(rows.first()).toContainText('grupo/proyecto!15')

  await rows.filter({ hasText: 'Arreglar la integración' }).click()
  await expect.poll(opened).toContain('https://gitlab.com/grupo/otro/-/merge_requests/3')

  await view.getByRole('button', { name: 'Desconectar' }).click()
  await win.locator('dialog.confirm').getByRole('button', { name: 'Desconectar' }).click()
  await expect(view).toContainText('Conecta TermIA con tu cuenta de gitlab.com')
  expect(gitlab.revoked).toEqual(['renovar-e2e-1-0123456789'])

  gitlab.server.close()
  await closeApp(app)
})

test('GitLab: sin Application ID explica qué falta', async () => {
  const { app, win } = await launchApp({ env: { TERMIA_SECURITY_BIN: FAKE_SECURITY } })
  await win.getByRole('button', { name: 'GitLab' }).click()
  await expect(win.locator('[data-testid="view-gitlab"]')).toContainText('gitlab.aplicacion')
  await expect(win.locator('[data-testid="view-gitlab"]').getByRole('button', { name: 'Conectar' })).toHaveCount(0)
  await closeApp(app)
})

test('GitLab: con un token personal ofrece OAuth y Desconectar avisa qué borra', async () => {
  const gitlab = await fakeGitlab()
  const { app, win } = await launchApp({
    env: { TERMIA_GITLAB_BASE: gitlab.base, TERMIA_SECURITY_BIN: FAKE_SECURITY },
    prepare: ({ home, userData }) => {
      writeFileSync(join(userData, 'config.json'), JSON.stringify({ gitlab: { aplicacion: 'appprueba0123456789' } }))
      mkdirSync(join(home, '.llavero-falso'))
      writeFileSync(join(home, '.llavero-falso', 'termia_gitlab__GITLAB_TOKEN'), 'glpat-prueba-e2e-1234567890')
    }
  })
  await win.getByRole('button', { name: 'GitLab' }).click()
  const view = win.locator('[data-testid="view-gitlab"]')
  await expect(view).toContainText('Conectado con un token personal')
  await expect(view.getByRole('button', { name: 'Conectar con OAuth' })).toBeVisible()
  await view.getByRole('button', { name: 'Desconectar' }).click()
  await expect(win.locator('dialog.confirm')).toContainText('termia-secreto')
  await win.locator('dialog.confirm').getByRole('button', { name: 'Desconectar' }).click()
  await expect(view).toContainText('Conecta TermIA con tu cuenta de gitlab.com')
  gitlab.server.close()
  await closeApp(app)
})
