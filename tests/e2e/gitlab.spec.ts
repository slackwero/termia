import { test, expect, type ElectronApplication, type Page } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer as createHttpServer, type Server } from 'node:http'
import { createServer } from 'node:net'
import { join, resolve } from 'node:path'
import { clickMenu, closeApp, launchApp, typeInConsole } from './helpers'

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

const FAKE_CLAUDE = resolve(__dirname, 'fixtures/fake-claude-session.sh')
const SID = '11111111-2222-4333-8444-555555555555'
const PAT = 'glpat-prueba-e2e-1234567890'
const now = (): string => new Date().toISOString()

// Lo que el GitLab falso sabe de cada proyecto; las pruebas lo cambian en vivo.
interface World {
  projects: Array<{ id: number; path_with_namespace: string; name: string }>
  open: Record<number, unknown[]>
  mrPipes: Record<string, unknown[]>
  mine: Record<number, unknown[]>
  byRef: Record<string, unknown[]>
  pipes: Record<string, unknown>
  jobs: Record<string, unknown[]>
  traces: Record<string, string>
  jobInfo: Record<string, unknown>
  bridges: Record<string, unknown[]>
  // hallazgos de seguridad por `ruta:iid` del pipeline
  findings: Record<string, unknown[]>
}

const emptyWorld = (): World => ({ projects: [], open: {}, mrPipes: {}, mine: {}, byRef: {}, pipes: {}, jobs: {}, traces: {}, jobInfo: {}, bridges: {}, findings: {} })

// Un GitLab falso: emite tokens y solo acepta el último de acceso que emitió.
async function fakeGitlab(
  opts: { username?: string; world?: World } = {}
): Promise<{ base: string; revoked: string[]; server: Server; world: World }> {
  const world = opts.world ?? emptyWorld()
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
      const pat = req.headers['private-token'] === PAT
      if (!pat && req.headers.authorization !== `Bearer ${current}`) return send(401, { message: '401 Unauthorized' })
      const p = url.pathname
      if (p === '/api/v4/user') return send(200, { username: opts.username ?? 'prueba' })
      if (req.method === 'POST' && p === '/api/graphql') {
        const vars = (JSON.parse(raw) as { variables: { path: string; iid: string } }).variables
        const nodes = world.findings[`${vars.path}:${vars.iid}`]
        return send(200, { data: { project: { pipeline: nodes ? { securityReportFindings: { pageInfo: { hasNextPage: false, endCursor: null }, nodes } } : null } } })
      }
      let m = /^\/api\/v4\/projects\/([^/]+)$/.exec(p)
      if (m) {
        const key = decodeURIComponent(m[1]!)
        const project = world.projects.find((x) => String(x.id) === key || x.path_with_namespace === key)
        return project ? send(200, project) : send(404, {})
      }
      m = /^\/api\/v4\/projects\/(\d+)\/(.*)$/.exec(p)
      if (!m) return send(404, {})
      const id = Number(m[1])
      const rest = m[2]!
      if (rest === 'merge_requests') return send(200, url.searchParams.get('state') === 'opened' ? (world.open[id] ?? []) : [])
      let r = /^merge_requests\/(\d+)\/pipelines$/.exec(rest)
      if (r) return send(200, world.mrPipes[`${id}:${r[1]}`] ?? [])
      if (rest === 'pipelines') {
        if (url.searchParams.get('username')) return send(200, world.mine[id] ?? [])
        return send(200, world.byRef[`${id}:${url.searchParams.get('ref')}`] ?? [])
      }
      r = /^pipelines\/(\d+)\/(jobs|bridges)$/.exec(rest)
      if (r) return send(200, r[2] === 'jobs' ? (world.jobs[`${id}:${r[1]}`] ?? []) : (world.bridges[`${id}:${r[1]}`] ?? []))
      r = /^pipelines\/(\d+)$/.exec(rest)
      if (r) return world.pipes[`${id}:${r[1]}`] ? send(200, world.pipes[`${id}:${r[1]}`]) : send(404, {})
      r = /^jobs\/(\d+)\/trace$/.exec(rest)
      if (r) {
        res.writeHead(200, { 'Content-Type': 'text/plain' })
        return res.end(world.traces[`${id}:${r[1]}`] ?? '')
      }
      r = /^jobs\/(\d+)$/.exec(rest)
      if (r) return world.jobInfo[`${id}:${r[1]}`] ? send(200, world.jobInfo[`${id}:${r[1]}`]) : send(404, {})
      send(404, {})
    })
  })
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', () => ok()))
  const { port } = server.address() as { port: number }
  return { base: `http://127.0.0.1:${port}`, revoked, server, world }
}

test('GitLab: conectar con OAuth, sin repos en las consolas muestra el estado vacío, y desconectar', async () => {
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

  await expect(view.getByTestId('gitlab-user')).toHaveText('@prueba')
  // La consola está en la carpeta personal, que no es un repo: no hay nada que mostrar.
  await expect(view.getByTestId('gitlab-empty')).toContainText('Ninguna consola abierta trabaja con un repo de GitLab')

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

test('GitLab: un usuario y un MR largos no se salen de la barra ni esconden datos', async () => {
  const world = repoWorld()
  world.open[1] = [mrOf(5, { title: 'Ajustar la configuración del pipeline de integración continua con un título bastante largo', source_branch: 'feature/una-rama-con-nombre-bastante-largo', author: { username: 'NombreDeUsuarioMuyLargo.CONSULTORA' } })]
  const gitlab = await fakeGitlab({ username: 'NombreDeUsuarioMuyLargo.CONSULTORA', world })
  const { app, win } = await launchInRepo(gitlab.base)
  const view = await openGitlab(win)
  const row = view.locator('[data-testid="gitlab-mr"]')
  await expect(row).toHaveCount(1)
  await expect(view.getByTestId('gitlab-user')).toHaveText('@NombreDeUsuarioMuyLargo.CONSULTORA')

  // Nada empuja la barra hacia el lado.
  const sidebar = win.locator('[data-testid="sidebar"]')
  const overflow = await sidebar.evaluate((el) => el.scrollWidth - el.clientWidth)
  expect(overflow).toBe(0)

  // Actualizar queda entero dentro de la barra.
  const box = (await sidebar.boundingBox())!
  const button = (await view.getByRole('button', { name: 'Actualizar' }).boundingBox())!
  expect(button.x + button.width).toBeLessThanOrEqual(box.x + box.width)

  // La rama larga y el estado se ven, sin cortarse con puntos suspensivos.
  await expect(row).toContainText('feature/una-rama-con-nombre-bastante-largo → intg')
  await expect(row).toContainText('listo para merge')
  const clipped = await row.evaluate((el) =>
    [...el.querySelectorAll('.gitlab__mr-meta *')].filter((n) => n.scrollWidth > n.clientWidth).map((n) => n.textContent)
  )
  expect(clipped).toEqual([])

  gitlab.server.close()
  await closeApp(app)
})

test('GitLab: un token rechazado sin Application ID no ofrece Conectar', async () => {
  const gitlab = await fakeGitlab()
  const { app, win } = await launchApp({
    env: { TERMIA_GITLAB_BASE: gitlab.base, TERMIA_SECURITY_BIN: FAKE_SECURITY },
    prepare: ({ home }) => {
      mkdirSync(join(home, '.llavero-falso'))
      writeFileSync(join(home, '.llavero-falso', 'termia_gitlab__GITLAB_TOKEN'), 'glpat-prueba-vencido-123456789')
    }
  })
  await win.getByRole('button', { name: 'GitLab' }).click()
  const view = win.locator('[data-testid="view-gitlab"]')
  await expect(view).toContainText('gitlab.aplicacion')
  await expect(view.getByRole('button', { name: 'Conectar' })).toHaveCount(0)
  gitlab.server.close()
  await closeApp(app)
})

test('GitLab: un error en la sección gitlab de config.json se muestra en la vista', async () => {
  const { app, win } = await launchApp({
    env: { TERMIA_SECURITY_BIN: FAKE_SECURITY },
    prepare: ({ userData }) => {
      writeFileSync(join(userData, 'config.json'), JSON.stringify({ gitlab: { aplicacion: 'no valida!' } }))
    }
  })
  await win.getByRole('button', { name: 'GitLab' }).click()
  await expect(win.getByTestId('gitlab-config-error')).toContainText('aplicacion debe ser el Application ID')
  await closeApp(app)
})

test('GitLab: al salir de la vista y volver mientras se espera la autorización, el aviso y Cancelar siguen', async () => {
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
    shell.openExternal = async () => {}
  })
  await win.getByRole('button', { name: 'GitLab' }).click()
  const view = win.locator('[data-testid="view-gitlab"]')
  await view.getByRole('button', { name: 'Conectar' }).click()
  await expect(view.getByTestId('gitlab-waiting')).toBeVisible()

  await win.getByRole('button', { name: 'Historial' }).click()
  await expect(view).toHaveCount(0)
  await win.getByRole('button', { name: 'GitLab' }).click()
  await expect(view.getByTestId('gitlab-waiting')).toBeVisible()

  await view.getByRole('button', { name: 'Cancelar' }).click()
  await expect(view.getByTestId('gitlab-waiting')).toHaveCount(0)
  await expect(view.getByRole('button', { name: 'Conectar' })).toBeVisible()
  await expect(view.getByRole('alert')).toHaveCount(0)
  gitlab.server.close()
  await closeApp(app)
})

// Un repo local con remote de gitlab.com: grupo/api-pagos (proyecto 1), en la rama dev.
function makeRepo(home: string): string {
  const repo = join(home, 'repos', 'api-pagos')
  mkdirSync(repo, { recursive: true })
  execFileSync('git', ['init', '-q', '-b', 'dev', repo])
  execFileSync('git', ['-C', repo, 'remote', 'add', 'origin', 'git@gitlab.com:grupo/api-pagos.git'])
  return repo
}

const pipeOf = (id: number, status: string, ref: string, extra: Record<string, unknown> = {}) => ({
  id,
  iid: id,
  project_id: 1,
  ref,
  status,
  web_url: `https://gitlab.com/grupo/api-pagos/-/pipelines/${id}`,
  updated_at: now(),
  ...extra
})

const mrOf = (iid: number, extra: Record<string, unknown> = {}) => ({
  iid,
  title: 'Promoción de dev a intg',
  source_branch: 'dev',
  target_branch: 'intg',
  web_url: `https://gitlab.com/grupo/api-pagos/-/merge_requests/${iid}`,
  detailed_merge_status: 'mergeable',
  author: { username: 'prueba' },
  assignees: [],
  ...extra
})

// Un mundo con el proyecto de la carpeta (1) y uno vecino (2), un MR !5 de dev
// con su pipeline corriendo y el pipeline de la rama dev.
function repoWorld(): World {
  const w = emptyWorld()
  w.projects = [
    { id: 1, path_with_namespace: 'grupo/api-pagos', name: 'api-pagos' },
    { id: 2, path_with_namespace: 'grupo/api-cambios', name: 'api-cambios' }
  ]
  w.open[1] = [mrOf(5)]
  w.mrPipes['1:5'] = [pipeOf(40, 'running', 'refs/merge-requests/5/head')]
  w.pipes['1:40'] = pipeOf(40, 'running', 'refs/merge-requests/5/head')
  w.jobs['1:40'] = [
    { id: 4, name: 'deploy', stage: 'deploy', status: 'created' },
    { id: 3, name: 'test-e2e', stage: 'test', status: 'pending' },
    { id: 2, name: 'test-unit', stage: 'test', status: 'running' },
    { id: 1, name: 'build', stage: 'build', status: 'success' }
  ]
  w.byRef['1:dev'] = [pipeOf(30, 'success', 'dev', { finished_at: now() })]
  return w
}

async function launchInRepo(base: string, opts: { claude?: boolean } = {}): Promise<{ app: ElectronApplication; win: Page; home: string; repo: string }> {
  let repo = ''
  const { app, win, home } = await launchApp({
    env: { TERMIA_GITLAB_BASE: base, TERMIA_SECURITY_BIN: FAKE_SECURITY, TERMIA_CLAUDE_BIN: resolve(__dirname, 'fixtures/fake-claude.sh') },
    prepare: ({ home }) => {
      repo = makeRepo(home)
      mkdirSync(join(home, '.llavero-falso'))
      writeFileSync(join(home, '.llavero-falso', 'termia_gitlab__GITLAB_TOKEN'), PAT)
      if (opts.claude) writeFileSync(join(home, '.zshrc'), `claude() { "${FAKE_CLAUDE}" "$@"; }\n`)
    }
  })
  await typeInConsole(win, `cd ${repo}\n`)
  await expect(win.locator('[data-testid="tab"][data-active="true"]')).toContainText('api-pagos')
  return { app, win, home, repo }
}

async function openGitlab(win: Page) {
  await win.getByRole('button', { name: 'GitLab' }).click()
  return win.locator('[data-testid="view-gitlab"]')
}

async function recordNotifications(app: ElectronApplication): Promise<void> {
  await app.evaluate(({ Notification }) => {
    const g = globalThis as unknown as { __avisos: { title: string; body: string }[]; __avisosVivos: unknown[] }
    g.__avisos = []
    g.__avisosVivos = []
    Notification.prototype.show = function (this: { title: string; body: string }) {
      g.__avisos.push({ title: this.title, body: this.body })
      g.__avisosVivos.push(this)
    }
  })
}

// Hace clic en el aviso número `i`, como si se tocara en el centro de notificaciones.
async function clickNotification(app: ElectronApplication, i: number): Promise<void> {
  await app.evaluate((_e, n) => {
    const vivos = (globalThis as unknown as { __avisosVivos: Array<{ emit: (ev: string) => void }> }).__avisosVivos
    vivos[n]!.emit('click')
  }, i)
}

async function captureOpened(app: ElectronApplication): Promise<() => Promise<string[]>> {
  await app.evaluate(({ shell }) => {
    const opened: string[] = []
    ;(globalThis as unknown as { __opened: string[] }).__opened = opened
    shell.openExternal = async (url: string) => {
      opened.push(url)
    }
  })
  return () => app.evaluate(() => (globalThis as unknown as { __opened: string[] }).__opened)
}

const notifications = (app: ElectronApplication): Promise<{ title: string; body: string }[]> =>
  app.evaluate(() => (globalThis as unknown as { __avisos: { title: string; body: string }[] }).__avisos)

test('GitLab: muestra el repo de la carpeta de la consola con su MR, su pipeline y la barra de estado', async () => {
  const gitlab = await fakeGitlab({ world: repoWorld() })
  const { app, win, repo } = await launchInRepo(gitlab.base)
  const view = await openGitlab(win)
  const group = view.locator(`[data-testid="gitlab-group"][data-folder="${repo}"]`)
  await expect(group).toBeVisible()
  const block = group.locator('[data-testid="gitlab-repo"][data-project="grupo/api-pagos"]')
  await expect(block).toHaveAttribute('data-origin', 'folder')
  await expect(block).toContainText('dev')
  const mr = block.locator('[data-testid="gitlab-mr"]')
  await expect(mr).toContainText('Promoción de dev a intg')
  await expect(mr).toContainText('!5 dev → intg')
  await expect(mr).toContainText('listo para merge')
  const pipeline = mr.locator('[data-testid="gitlab-pipeline"]')
  await expect(pipeline).toHaveAttribute('data-status', 'running')
  await expect(pipeline).toContainText('1/4 test')
  // El repo de la carpeta no se puede dejar de seguir.
  await expect(block.getByTestId('gitlab-hide')).toHaveCount(0)

  // Al desplegar el pipeline se ven sus etapas.
  await pipeline.getByRole('button', { name: /!5/ }).click()
  await expect(pipeline.getByTestId('gitlab-pipeline-detail')).toContainText('test-unit')

  // La barra de estado: el pipeline de la rama y su MR.
  const status = win.getByTestId('statusbar-gitlab')
  await expect(status).toContainText('✓')
  await expect(status).toContainText('!5')
  await expect(status).toHaveAttribute('title', /Pipeline de dev: pasó/)

  gitlab.server.close()
  await closeApp(app)
})

test('GitLab: Ver log abre una pestaña de solo lectura sin el token, y Explicar usa el panel', async () => {
  const world = repoWorld()
  world.mrPipes['1:5'] = [pipeOf(40, 'failed', 'refs/merge-requests/5/head', { finished_at: now() })]
  world.pipes['1:40'] = pipeOf(40, 'failed', 'refs/merge-requests/5/head')
  world.jobs['1:40'] = [{ id: 9, name: 'test-unit', stage: 'test', status: 'failed', web_url: 'https://gitlab.com/grupo/api-pagos/-/jobs/9' }]
  world.jobInfo['1:9'] = { id: 9, name: 'test-unit', stage: 'test', status: 'failed', ref: 'refs/merge-requests/5/head' }
  world.traces['1:9'] = `\u001b[32m$ npm test\u001b[0m\nFAILED tests/pago.test.ts\nexport TOKEN=${PAT}\n`
  const gitlab = await fakeGitlab({ world })
  const { app, win, home } = await launchInRepo(gitlab.base)
  const view = await openGitlab(win)
  const failed = view.locator('[data-testid="gitlab-job-failed"]')
  await expect(failed).toContainText('test-unit')
  await failed.getByTestId('gitlab-view-log').click()
  const log = win.locator('[data-testid="ci-log"][data-active="true"]')
  await expect(log).toHaveAttribute('data-state', 'ok')
  await expect(log).toContainText('FAILED tests/pago.test.ts')
  await expect(log).not.toContainText('glpat-prueba-e2e')
  await expect(log).not.toContainText('[32m')
  await expect(win.locator('[data-testid="tab"][data-active="true"]')).toContainText('test-unit · api-pagos')
  await expect(win.getByTestId('statusbar')).toContainText('solo lectura')
  // Volver a abrirlo no duplica la pestaña.
  await failed.getByTestId('gitlab-view-log').click()
  await expect(win.locator('[data-testid="tab"][data-kind="editor"]')).toHaveCount(1)

  // Explicar: la consola pasa al frente y el panel muestra la respuesta de Claude.
  await failed.getByTestId('gitlab-explain-job').click()
  const panel = win.getByTestId('explain-panel')
  await expect(panel).toContainText('test-unit · api-pagos !5')
  await expect(panel).toContainText('EXPLICACIÓN FALSA')
  const asked = readFileSync(join(home, 'entrada-claude.txt'), 'utf8')
  expect(asked).toContain('Un job de CI de GitLab falló.')
  expect(asked).toContain('Proyecto: grupo/api-pagos')
  expect(asked).toContain('FAILED tests/pago.test.ts')
  expect(asked).not.toContain('glpat-prueba-e2e')

  gitlab.server.close()
  await closeApp(app)
})

test('GitLab: un repo que tocó Claude aparece en el grupo, y la × lo oculta', async () => {
  const gitlab = await fakeGitlab({ world: repoWorld() })
  const { app, win, home, repo } = await launchInRepo(gitlab.base, { claude: true })
  await typeInConsole(win, 'claude\n')
  const sessions = join(home, '.claude', 'sessions')
  await expect.poll(() => (existsSync(sessions) ? readdirSync(sessions).length : 0)).toBe(1)
  // Claude «llamó» a una herramienta de GitLab con el proyecto 2.
  const transcript = join(home, '.claude', 'projects', repo.replace(/[^A-Za-z0-9]/g, '-'), `${SID}.jsonl`)
  appendFileSync(
    transcript,
    JSON.stringify({ timestamp: now(), message: { content: [{ type: 'tool_use', name: 'mcp__gitlab__list_pipelines', input: { project_id: '2' } }] } }) + '\n'
  )
  const view = await openGitlab(win)
  await view.getByRole('button', { name: 'Actualizar' }).click()
  const vecino = view.locator('[data-testid="gitlab-repo"][data-project="grupo/api-cambios"]')
  await expect(vecino).toHaveAttribute('data-origin', 'claude')
  await expect(vecino).toContainText('Nada en movimiento')
  await vecino.getByTestId('gitlab-hide').click()
  await expect(vecino).toHaveCount(0)
  await view.getByRole('button', { name: 'Actualizar' }).click()
  await expect(view.locator('[data-testid="gitlab-repo"][data-project="grupo/api-pagos"]')).toBeVisible()
  await expect(vecino).toHaveCount(0)

  gitlab.server.close()
  await closeApp(app)
})

test('GitLab: un pipeline que termina dispara el aviso una vez', async () => {
  const world = repoWorld()
  const gitlab = await fakeGitlab({ world })
  const { app, win } = await launchInRepo(gitlab.base)
  await recordNotifications(app)
  const view = await openGitlab(win)
  const pipeline = view.locator('[data-testid="gitlab-mr"] [data-testid="gitlab-pipeline"]')
  await expect(pipeline).toHaveAttribute('data-status', 'running')

  // El pipeline falla en test-unit.
  world.mrPipes['1:5'] = [pipeOf(40, 'failed', 'refs/merge-requests/5/head', { finished_at: now() })]
  world.pipes['1:40'] = pipeOf(40, 'failed', 'refs/merge-requests/5/head', { finished_at: now() })
  world.jobs['1:40'] = [{ id: 2, name: 'test-unit', stage: 'test', status: 'failed' }]
  await view.getByRole('button', { name: 'Actualizar' }).click()
  await expect(pipeline).toHaveAttribute('data-status', 'failed')
  await expect.poll(() => notifications(app)).toEqual([{ title: '✗ api-pagos: falló el pipeline de !5', body: 'test-unit · hace un momento' }])
  await view.getByRole('button', { name: 'Actualizar' }).click()
  await expect(view.locator('[data-testid="gitlab-job-failed"]')).toContainText('test-unit')
  expect(await notifications(app)).toHaveLength(1)

  gitlab.server.close()
  await closeApp(app)
})

test('GitLab: un pipeline que falla por un hijo muestra el bridge, y el job del hijo trae sus botones', async () => {
  const world = repoWorld()
  world.mine[1] = [pipeOf(50, 'failed', 'master', { finished_at: now() })]
  world.pipes['1:50'] = pipeOf(50, 'failed', 'master', { finished_at: now() })
  world.jobs['1:50'] = [{ id: 51, name: 'build', stage: 'build', status: 'success' }]
  world.bridges['1:50'] = [{ id: 55, name: 'desplegar', stage: 'deploy', status: 'failed', downstream_pipeline: { id: 60, project_id: 1, status: 'failed' } }]
  world.pipes['1:60'] = pipeOf(60, 'failed', 'master', { finished_at: now() })
  world.jobs['1:60'] = [{ id: 61, name: 'deploy-k8s', stage: 'deploy', status: 'failed' }]
  const gitlab = await fakeGitlab({ world })
  const { app, win } = await launchInRepo(gitlab.base)
  const view = await openGitlab(win)
  const parent = view.locator('[data-testid="gitlab-pipeline"][data-pipeline="50"]')
  const bridge = parent.locator('[data-testid="gitlab-job-failed"]').first()
  await expect(bridge).toContainText('desplegar')
  await expect(bridge).toContainText('falló su pipeline hijo')
  await expect(bridge.getByTestId('gitlab-view-log')).toHaveCount(0)

  await parent.getByRole('button', { name: /master/ }).first().click()
  const child = parent.locator('[data-testid="gitlab-pipeline"][data-pipeline="60"]')
  await child.getByRole('button', { name: /desplegar/ }).first().click()
  const childJob = child.locator('[data-testid="gitlab-job-failed"]').filter({ hasText: 'deploy-k8s' })
  await expect(childJob.getByTestId('gitlab-view-log')).toBeVisible()
  await expect(childJob.getByTestId('gitlab-explain-job')).toBeVisible()

  gitlab.server.close()
  await closeApp(app)
})

test('GitLab: una consola nueva en otro repo aparece al abrir la vista, sin esperar', async () => {
  const world = repoWorld()
  world.projects.push({ id: 3, path_with_namespace: 'grupo/web', name: 'web' })
  const gitlab = await fakeGitlab({ world })
  const { app, win, home } = await launchInRepo(gitlab.base)
  // La barra de estado ya consulta GitLab por la primera consola.
  await expect(win.getByTestId('statusbar-gitlab')).toBeVisible()
  const web = join(home, 'repos', 'web')
  mkdirSync(web, { recursive: true })
  execFileSync('git', ['init', '-q', '-b', 'main', web])
  execFileSync('git', ['-C', web, 'remote', 'add', 'origin', 'git@gitlab.com:grupo/web.git'])
  await clickMenu(app, 'new-console')
  await typeInConsole(win, `cd ${web}\n`)
  await expect(win.locator('[data-testid="tab"][data-active="true"]')).toContainText('web')
  const view = await openGitlab(win)
  await expect(view.locator('[data-testid="gitlab-repo"][data-project="grupo/web"]')).toBeVisible({ timeout: 5000 })

  gitlab.server.close()
  await closeApp(app)
})

test('GitLab: la pestaña del log lleva el nombre entero del job, con «/», y su propio ícono', async () => {
  const world = repoWorld()
  world.mrPipes['1:5'] = [pipeOf(40, 'failed', 'refs/merge-requests/5/head', { finished_at: now() })]
  world.pipes['1:40'] = pipeOf(40, 'failed', 'refs/merge-requests/5/head')
  world.jobs['1:40'] = [{ id: 9, name: 'deploy/prod', stage: 'deploy', status: 'failed' }]
  world.traces['1:9'] = 'falló el deploy\n'
  const gitlab = await fakeGitlab({ world })
  const { app, win } = await launchInRepo(gitlab.base)
  const view = await openGitlab(win)
  await view.locator('[data-testid="gitlab-job-failed"]').getByTestId('gitlab-view-log').click()
  const tab = win.locator('[data-testid="tab"][data-active="true"]')
  await expect(tab).toContainText('deploy/prod · api-pagos')
  await expect(tab.locator('[data-icon="log"]')).toHaveCount(1)
  await expect(win.locator('[data-testid="ci-log"][data-active="true"]')).toContainText('falló el deploy')

  gitlab.server.close()
  await closeApp(app)
})

test('GitLab: los hallazgos de seguridad se cuentan y cada uno abre GitLab', async () => {
  const world = repoWorld()
  world.mine[1] = [pipeOf(60, 'success', 'master', { finished_at: now() })]
  world.pipes['1:60'] = pipeOf(60, 'success', 'master', { finished_at: now() })
  world.findings['grupo/api-pagos:60'] = [
    { title: 'Inyección SQL', severity: 'HIGH', scanner: { name: 'Semgrep' }, vulnerability: { webUrl: 'https://gitlab.com/grupo/api-pagos/-/security/vulnerabilities/3' } },
    { title: 'Dependencia vieja', severity: 'LOW', vulnerability: null }
  ]
  const gitlab = await fakeGitlab({ world })
  const { app, win } = await launchInRepo(gitlab.base)
  const opened = await captureOpened(app)
  const view = await openGitlab(win)
  const security = view.getByTestId('gitlab-security')
  await expect(security).toContainText('1 alta · 1 baja')
  await security.click()
  const findings = view.getByTestId('gitlab-finding')
  await expect(findings).toHaveCount(2)
  await findings.nth(0).click()
  await findings.nth(1).click()
  // El primero, a su vulnerabilidad; el segundo no tiene: a la pestaña de seguridad del pipeline.
  await expect
    .poll(opened)
    .toEqual(['https://gitlab.com/grupo/api-pagos/-/security/vulnerabilities/3', 'https://gitlab.com/grupo/api-pagos/-/pipelines/60/security'])

  gitlab.server.close()
  await closeApp(app)
})

test('GitLab: el clic en el aviso de un pipeline que no es una fila lo muestra arriba, desplegado', async () => {
  const world = repoWorld()
  // La rama dev tiene el MR !5: su pipeline de rama no es una fila, va solo en la barra de estado.
  world.byRef['1:dev'] = [pipeOf(31, 'running', 'dev')]
  world.pipes['1:31'] = pipeOf(31, 'running', 'dev')
  world.jobs['1:31'] = [{ id: 7, name: 'lint', stage: 'test', status: 'running' }]
  const gitlab = await fakeGitlab({ world })
  const { app, win } = await launchInRepo(gitlab.base)
  await recordNotifications(app)
  const view = await openGitlab(win)
  await expect(view.locator('[data-testid="gitlab-mr"] [data-testid="gitlab-pipeline"]')).toHaveAttribute('data-status', 'running')
  await expect(view.locator('[data-testid="gitlab-pipeline"][data-pipeline="31"]')).toHaveCount(0)

  world.byRef['1:dev'] = [pipeOf(31, 'failed', 'dev', { finished_at: now() })]
  world.pipes['1:31'] = pipeOf(31, 'failed', 'dev', { finished_at: now() })
  world.jobs['1:31'] = [{ id: 7, name: 'lint', stage: 'test', status: 'failed' }]
  await view.getByRole('button', { name: 'Actualizar' }).click()
  await expect.poll(() => notifications(app)).toEqual([{ title: '✗ api-pagos: falló el pipeline de !5', body: 'lint · hace un momento' }])

  // Con otra vista abierta, el clic en el aviso vuelve a GitLab con el pipeline desplegado.
  await win.getByRole('button', { name: 'Historial' }).click()
  await expect(view).toHaveCount(0)
  await clickNotification(app, 0)
  const revealed = view.getByTestId('gitlab-revealed')
  await expect(revealed.locator('[data-testid="gitlab-pipeline"][data-pipeline="31"]')).toHaveAttribute('data-status', 'failed')
  await expect(revealed.getByTestId('gitlab-pipeline-detail')).toContainText('lint')
  await expect(revealed.getByTestId('gitlab-view-log').first()).toBeVisible()
  await revealed.getByRole('button', { name: 'Cerrar' }).click()
  await expect(view.getByTestId('gitlab-revealed')).toHaveCount(0)

  gitlab.server.close()
  await closeApp(app)
})

test('GitLab: el clic en el pipeline de la barra de estado lo muestra desplegado en la vista, al día', async () => {
  const world = repoWorld()
  world.byRef['1:dev'] = [pipeOf(30, 'running', 'dev')]
  world.pipes['1:30'] = pipeOf(30, 'running', 'dev')
  world.jobs['1:30'] = [{ id: 11, name: 'build', stage: 'build', status: 'running' }]
  const gitlab = await fakeGitlab({ world })
  const { app, win } = await launchInRepo(gitlab.base)
  const status = win.getByTestId('statusbar-gitlab')
  await expect(status).toContainText('⟳')
  await status.click()
  const view = win.locator('[data-testid="view-gitlab"]')
  const revealed = view.getByTestId('gitlab-revealed')
  await expect(revealed).toContainText('api-pagos')
  const row = revealed.locator('[data-testid="gitlab-pipeline"][data-pipeline="30"]')
  await expect(row).toHaveAttribute('data-status', 'running')
  await expect(revealed.locator('[data-testid="gitlab-job"]')).toHaveAttribute('data-status', 'running')

  // Termina: el bloque sigue al día, con el detalle vuelto a pedir.
  world.byRef['1:dev'] = [pipeOf(30, 'success', 'dev', { finished_at: now() })]
  world.pipes['1:30'] = pipeOf(30, 'success', 'dev', { finished_at: now() })
  world.jobs['1:30'] = [{ id: 11, name: 'build', stage: 'build', status: 'success' }]
  await view.getByRole('button', { name: 'Actualizar' }).click()
  await expect(row).toHaveAttribute('data-status', 'success')
  await expect(revealed.locator('[data-testid="gitlab-job"]')).toHaveAttribute('data-status', 'success')

  // Otro pipeline (de un proyecto que ya no está en las consolas): no arrastra el detalle del anterior.
  const other = { ...pipeOf(77, 'failed', 'main'), project_id: 999 }
  await app.evaluate(({ BrowserWindow }, pipeline) => {
    const p = pipeline as { id: number; project_id: number; ref: string; status: string; web_url: string; updated_at: string }
    BrowserWindow.getAllWindows()[0]!.webContents.send('gitlab:revealPipeline', {
      pipeline: { id: p.id, projectId: p.project_id, ref: p.ref, status: p.status, url: p.web_url, updatedAt: p.updated_at, finishedAt: null, progress: null, failedJobs: [], security: null },
      repo: 'otro',
      label: 'main'
    })
  }, other)
  await expect(revealed.locator('[data-testid="gitlab-pipeline"][data-pipeline="77"]')).toBeVisible()
  await expect(revealed.getByTestId('gitlab-pipeline-detail')).toContainText('No se pudo leer el pipeline')
  await expect(revealed.getByTestId('gitlab-pipeline-detail')).not.toContainText('build')

  gitlab.server.close()
  await closeApp(app)
})

test('GitLab: el pipeline de la barra de estado que es una fila se despliega una vez, no cada vez que se abre la vista', async () => {
  const world = repoWorld()
  // Sin MR en la rama: su pipeline es una fila del repo.
  world.open[1] = []
  world.pipes['1:30'] = pipeOf(30, 'success', 'dev', { finished_at: now() })
  const gitlab = await fakeGitlab({ world })
  const { app, win } = await launchInRepo(gitlab.base)
  const status = win.getByTestId('statusbar-gitlab')
  await expect(status).toContainText('✓')
  await status.click()
  const view = win.locator('[data-testid="view-gitlab"]')
  const row = view.locator('[data-testid="gitlab-repo"] [data-testid="gitlab-pipeline"][data-pipeline="30"]')
  await expect(row.getByTestId('gitlab-pipeline-detail')).toBeVisible()
  await expect(view.getByTestId('gitlab-revealed')).toHaveCount(0)
  // Se pliega, se va a otra vista y se vuelve: sigue plegado.
  await row.getByRole('button', { name: /dev/ }).click()
  await expect(row.getByTestId('gitlab-pipeline-detail')).toHaveCount(0)
  await win.getByRole('button', { name: 'Historial' }).click()
  await expect(view).toHaveCount(0)
  await win.getByRole('button', { name: 'GitLab' }).click()
  await expect(row).toBeVisible()
  // Lo que se despliega solo lo hace al montarse la vista: se le da un momento.
  await win.waitForTimeout(500)
  await expect(row.getByTestId('gitlab-pipeline-detail')).toHaveCount(0)

  gitlab.server.close()
  await closeApp(app)
})

// Una segunda consola en el repo grupo/web (proyecto 3), que queda activa.
async function openWebConsole(app: ElectronApplication, win: Page, home: string): Promise<string> {
  const web = join(home, 'repos', 'web')
  mkdirSync(web, { recursive: true })
  execFileSync('git', ['init', '-q', '-b', 'main', web])
  execFileSync('git', ['-C', web, 'remote', 'add', 'origin', 'git@gitlab.com:grupo/web.git'])
  // Como en «una consola nueva en otro repo…»: la primera consola ya asentada.
  await expect(win.getByTestId('statusbar-gitlab')).toBeVisible()
  await clickMenu(app, 'new-console')
  await expect(win.locator('[data-testid="tab"]')).toHaveCount(2)
  await typeInConsole(win, `cd ${web}\n`)
  await expect(win.locator('[data-testid="tab"][data-active="true"]')).toContainText('web')
  return web
}

test('GitLab: con dos consolas, el grupo de la activa va abierto y el otro plegado con su resumen; lo plegado a mano se recuerda', async () => {
  const world = repoWorld()
  world.projects.push({ id: 3, path_with_namespace: 'grupo/web', name: 'web' })
  const gitlab = await fakeGitlab({ world })
  const { app, win, home, repo } = await launchInRepo(gitlab.base)
  const webDir = await openWebConsole(app, win, home)
  const view = await openGitlab(win)
  const pagos = view.locator(`[data-testid="gitlab-group"][data-folder="${repo}"]`)
  const web = view.locator(`[data-testid="gitlab-group"][data-folder="${webDir}"]`)
  await expect(web).toHaveAttribute('data-open', 'true')
  await expect(pagos).toHaveAttribute('data-open', 'false')
  await expect(pagos.getByTestId('gitlab-group-summary')).toContainText('1 repo')
  await expect(pagos.locator('[data-testid="gitlab-repo"]')).toHaveCount(0)

  // Sin tocar nada, el abierto sigue a la consola activa.
  await win.locator('[data-testid="tab"]').filter({ hasText: 'api-pagos' }).locator('.tab__label').click()
  await expect(pagos).toHaveAttribute('data-open', 'true')
  await expect(pagos.locator('[data-testid="gitlab-repo"]')).toHaveCount(1)
  await expect(web).toHaveAttribute('data-open', 'false')

  // Plegado a mano, ya no la sigue; y se recuerda al volver a la vista.
  await pagos.getByTestId('gitlab-group-toggle').click()
  await expect(pagos).toHaveAttribute('data-open', 'false')
  await win.locator('[data-testid="tab"]').filter({ hasText: 'web' }).locator('.tab__label').click()
  await win.locator('[data-testid="tab"]').filter({ hasText: 'api-pagos' }).locator('.tab__label').click()
  await expect(pagos).toHaveAttribute('data-open', 'false')
  await win.getByRole('button', { name: 'Historial' }).click()
  await expect(view).toHaveCount(0)
  await openGitlab(win)
  await expect(pagos).toHaveAttribute('data-open', 'false')

  gitlab.server.close()
  await closeApp(app)
})

test('GitLab: un repo plegado muestra su resumen en una línea y se recuerda', async () => {
  const gitlab = await fakeGitlab({ world: repoWorld() })
  const { app, win } = await launchInRepo(gitlab.base)
  const view = await openGitlab(win)
  const block = view.locator('[data-testid="gitlab-repo"][data-project="grupo/api-pagos"]')
  await expect(block).toHaveAttribute('data-open', 'true')
  await expect(block.locator('[data-testid="gitlab-mr"]')).toHaveCount(1)
  await block.getByTestId('gitlab-repo-toggle').click()
  await expect(block).toHaveAttribute('data-open', 'false')
  await expect(block.getByTestId('gitlab-repo-summary')).toContainText('!5')
  await expect(block.locator('[data-testid="gitlab-mr"]')).toHaveCount(0)
  await win.getByRole('button', { name: 'Historial' }).click()
  await expect(view).toHaveCount(0)
  await openGitlab(win)
  await expect(block).toHaveAttribute('data-open', 'false')
  await block.getByTestId('gitlab-repo-toggle').click()
  await expect(block.locator('[data-testid="gitlab-mr"]')).toHaveCount(1)

  gitlab.server.close()
  await closeApp(app)
})

test('GitLab: el clic en un aviso abre el grupo y el repo plegados de su pipeline', async () => {
  const world = repoWorld()
  const gitlab = await fakeGitlab({ world })
  const { app, win, repo } = await launchInRepo(gitlab.base)
  await recordNotifications(app)
  const view = await openGitlab(win)
  const group = view.locator(`[data-testid="gitlab-group"][data-folder="${repo}"]`)
  const block = view.locator('[data-testid="gitlab-repo"][data-project="grupo/api-pagos"]')
  await expect(block.locator('[data-testid="gitlab-pipeline"][data-pipeline="40"]')).toHaveAttribute('data-status', 'running')
  await block.getByTestId('gitlab-repo-toggle').click()
  await group.getByTestId('gitlab-group-toggle').click()
  await expect(group).toHaveAttribute('data-open', 'false')

  world.mrPipes['1:5'] = [pipeOf(40, 'failed', 'refs/merge-requests/5/head', { finished_at: now() })]
  world.pipes['1:40'] = pipeOf(40, 'failed', 'refs/merge-requests/5/head', { finished_at: now() })
  world.jobs['1:40'] = [{ id: 2, name: 'test-unit', stage: 'test', status: 'failed' }]
  await view.getByRole('button', { name: 'Actualizar' }).click()
  await expect.poll(() => notifications(app)).toHaveLength(1)
  await clickNotification(app, 0)
  await expect(group).toHaveAttribute('data-open', 'true')
  await expect(block).toHaveAttribute('data-open', 'true')
  await expect(block.locator('[data-testid="gitlab-pipeline"][data-pipeline="40"]').getByTestId('gitlab-pipeline-detail')).toContainText('test-unit')
  await expect(view.getByTestId('gitlab-revealed')).toHaveCount(0)

  gitlab.server.close()
  await closeApp(app)
})

test('GitLab: un nombre de carpeta largo se corta en su línea, junto a su flecha', async () => {
  const gitlab = await fakeGitlab({ world: repoWorld() })
  const { app, win, home } = await launchInRepo(gitlab.base)
  // Un clon del mismo repo en una carpeta de nombre largo.
  const long = join(home, 'repos', 'un-nombre-de-carpeta-bastante-largo-para-la-barra-lateral')
  mkdirSync(long, { recursive: true })
  execFileSync('git', ['init', '-q', '-b', 'dev', long])
  execFileSync('git', ['-C', long, 'remote', 'add', 'origin', 'git@gitlab.com:grupo/api-pagos.git'])
  await typeInConsole(win, `cd ${long}\n`)
  await expect(win.locator('[data-testid="tab"][data-active="true"]')).toContainText('un-nombre-de-carpeta')
  const view = await openGitlab(win)
  const toggle = view.locator(`[data-testid="gitlab-group"][data-folder="${long}"]`).getByTestId('gitlab-group-toggle')
  await expect(toggle).toBeVisible()
  const chevron = await toggle.locator('.gitlab__chevron').boundingBox()
  const name = await toggle.locator('.gitlab__group-name').boundingBox()
  expect(chevron && name).toBeTruthy()
  // En la misma línea: el centro de la flecha cae dentro del alto del nombre.
  const mid = chevron!.y + chevron!.height / 2
  expect(mid).toBeGreaterThanOrEqual(name!.y)
  expect(mid).toBeLessThanOrEqual(name!.y + name!.height)

  gitlab.server.close()
  await closeApp(app)
})
