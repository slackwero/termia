import { test, expect, type ElectronApplication, type Page } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { join, resolve } from 'node:path'
import { ACTIVE_ROWS, clickMenu, closeApp, launchApp, typeInConsole } from '../e2e/helpers'

// Las capturas del README. Todo es inventado: una carpeta personal temporal,
// repos de ejemplo con remotes de gitlab.com que no existen, un GitLab falso y
// los límites de Claude de ejemplo. Nada sale de la máquina de quien las corre.
const SALIDA = resolve(__dirname, '../../docs/capturas')
const FAKE_SECURITY = resolve(__dirname, '../e2e/fixtures/fake-security.sh')
const PAT = 'glpat-prueba-e2e-1234567890'
const ahora = (ms = 0): string => new Date(Date.now() - ms).toISOString()
const MIN = 60_000

interface Proyecto {
  id: number
  path_with_namespace: string
  name: string
}

// Un GitLab falso con proyectos, MRs, pipelines, jobs y hallazgos de ejemplo.
async function gitlabFalso(): Promise<{ base: string; server: Server }> {
  const proyectos: Proyecto[] = [
    { id: 1, path_with_namespace: 'acme/api-pagos', name: 'api-pagos' },
    { id: 2, path_with_namespace: 'acme/api-reportes', name: 'api-reportes' },
    { id: 3, path_with_namespace: 'acme/api-cambios', name: 'api-cambios' },
    { id: 4, path_with_namespace: 'acme/web-tienda', name: 'web-tienda' }
  ]
  const pipe = (id: number, project: number, status: string, ref: string, extra: Record<string, unknown> = {}) => ({
    id,
    iid: id,
    project_id: project,
    ref,
    status,
    web_url: `https://gitlab.com/${proyectos[project - 1]!.path_with_namespace}/-/pipelines/${id}`,
    updated_at: ahora(2 * MIN),
    ...extra
  })
  const mr = (iid: number, project: number, title: string, source: string, target: string, estado: string) => ({
    iid,
    title,
    source_branch: source,
    target_branch: target,
    web_url: `https://gitlab.com/${proyectos[project - 1]!.path_with_namespace}/-/merge_requests/${iid}`,
    detailed_merge_status: estado,
    author: { username: 'ana.dev' },
    assignees: []
  })
  const abiertos: Record<number, unknown[]> = {
    1: [mr(5, 1, 'Promoción de dev a intg', 'dev', 'intg', 'ci_still_running')],
    2: [mr(12, 2, 'Exportar el informe mensual en PDF', 'feat/informe-pdf', 'dev', 'not_approved')],
    4: [mr(31, 4, 'Nueva página de pago con tarjeta', 'feat/pago-tarjeta', 'main', 'mergeable')]
  }
  const pipelinesDeMr: Record<string, unknown[]> = {
    '1:5': [pipe(140, 1, 'running', 'refs/merge-requests/5/head')],
    '2:12': [pipe(230, 2, 'success', 'refs/merge-requests/12/head', { finished_at: ahora(25 * MIN) })],
    '4:31': [pipe(410, 4, 'success', 'refs/merge-requests/31/head', { finished_at: ahora(8 * MIN) })]
  }
  const propios: Record<number, unknown[]> = {
    3: [pipe(320, 3, 'failed', 'master', { finished_at: ahora(4 * MIN) })]
  }
  const porRama: Record<string, unknown[]> = {
    '1:dev': [pipe(139, 1, 'success', 'dev', { finished_at: ahora(40 * MIN) })],
    '4:feat/pago-tarjeta': [pipe(410, 4, 'success', 'feat/pago-tarjeta', { finished_at: ahora(8 * MIN) })]
  }
  const jobs: Record<string, unknown[]> = {
    '1:140': [
      { id: 1405, name: 'desplegar-intg', stage: 'deploy', status: 'created' },
      { id: 1404, name: 'sast', stage: 'test', status: 'success' },
      { id: 1403, name: 'test-e2e', stage: 'test', status: 'pending' },
      { id: 1402, name: 'test-unit', stage: 'test', status: 'running' },
      { id: 1401, name: 'build', stage: 'build', status: 'success' }
    ],
    '3:320': [
      { id: 3202, name: 'test-unit', stage: 'test', status: 'failed', web_url: 'https://gitlab.com/acme/api-cambios/-/jobs/3202' },
      { id: 3201, name: 'build', stage: 'build', status: 'success' }
    ]
  }
  const hallazgos: Record<number, unknown[]> = {
    230: [
      { title: 'Uso de una versión vulnerable de requests', severity: 'HIGH', scanner: { name: 'Dependency Scanning' }, location: { file: 'requirements.txt' } },
      { title: 'Plantilla sin escapar', severity: 'HIGH', scanner: { name: 'Semgrep' }, location: { file: 'app/pdf.py' } },
      { title: 'Encabezado de seguridad ausente', severity: 'MEDIUM', scanner: { name: 'Semgrep' }, location: { file: 'app/main.py' } }
    ]
  }
  const server = createServer((req, res) => {
    let raw = ''
    req.on('data', (c) => (raw += c))
    req.on('end', () => {
      const send = (status: number, body: unknown): void => {
        res.writeHead(status, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify(body))
      }
      if (req.headers['private-token'] !== PAT) return send(401, {})
      const url = new URL(req.url ?? '/', 'http://x')
      const p = url.pathname
      if (p === '/api/v4/user') return send(200, { username: 'ana.dev' })
      if (req.method === 'POST' && p === '/api/graphql') {
        const iid = Number((JSON.parse(raw) as { variables: { iid: string } }).variables.iid)
        const nodes = hallazgos[iid]
        return send(200, { data: { project: { pipeline: nodes ? { securityReportFindings: { nodes } } : null } } })
      }
      let m = /^\/api\/v4\/projects\/([^/]+)$/.exec(p)
      if (m) {
        const key = decodeURIComponent(m[1]!)
        const pr = proyectos.find((x) => String(x.id) === key || x.path_with_namespace === key)
        return pr ? send(200, pr) : send(404, {})
      }
      m = /^\/api\/v4\/projects\/(\d+)\/(.*)$/.exec(p)
      if (!m) return send(404, {})
      const id = Number(m[1])
      const rest = m[2]!
      if (rest === 'merge_requests') return send(200, url.searchParams.get('state') === 'opened' ? (abiertos[id] ?? []) : [])
      let r = /^merge_requests\/(\d+)\/pipelines$/.exec(rest)
      if (r) return send(200, pipelinesDeMr[`${id}:${r[1]}`] ?? [])
      if (rest === 'pipelines') {
        if (url.searchParams.get('username')) return send(200, propios[id] ?? [])
        return send(200, porRama[`${id}:${url.searchParams.get('ref')}`] ?? [])
      }
      r = /^pipelines\/(\d+)\/(jobs|bridges)$/.exec(rest)
      if (r) return send(200, r[2] === 'jobs' ? (jobs[`${id}:${r[1]}`] ?? []) : [])
      r = /^pipelines\/(\d+)$/.exec(rest)
      if (r) {
        const todos = [...Object.values(pipelinesDeMr), ...Object.values(propios), ...Object.values(porRama)].flat() as Array<{ id: number; project_id: number }>
        const uno = todos.find((x) => x.id === Number(r![1]) && x.project_id === id)
        return uno ? send(200, uno) : send(404, {})
      }
      send(404, {})
    })
  })
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', () => ok()))
  return { base: `http://127.0.0.1:${(server.address() as { port: number }).port}`, server }
}

// Un repo de ejemplo con un commit y un remote de gitlab.com inventado.
function repo(home: string, nombre: string, rama: string, archivos: Record<string, string>): string {
  const dir = join(home, 'proyectos', nombre)
  mkdirSync(dir, { recursive: true })
  for (const [rel, contenido] of Object.entries(archivos)) {
    mkdirSync(join(dir, rel, '..'), { recursive: true })
    writeFileSync(join(dir, rel), contenido)
  }
  const git = (...args: string[]): void => void execFileSync('git', ['-C', dir, ...args], { stdio: 'ignore' })
  git('init', '-q', '-b', rama)
  git('-c', 'user.name=Ana', '-c', 'user.email=ana@example.com', 'add', '.')
  git('-c', 'user.name=Ana', '-c', 'user.email=ana@example.com', 'commit', '-q', '-m', 'Primer commit')
  git('remote', 'add', 'origin', `git@gitlab.com:acme/${nombre}.git`)
  return dir
}

async function preparar(): Promise<{ app: ElectronApplication; win: Page; server: Server }> {
  const gitlab = await gitlabFalso()
  const { app, win } = await launchApp({
    env: { TERMIA_GITLAB_BASE: gitlab.base, TERMIA_SECURITY_BIN: FAKE_SECURITY },
    prepare: ({ home, userData }) => {
      // Un prompt corto, sin el nombre de la máquina.
      writeFileSync(join(home, '.zshrc'), "PROMPT='%F{cyan}%1~%f %# '\n")
      const pagos = repo(home, 'api-pagos', 'dev', {
        'README.md': '# api-pagos\n\nCobros y reembolsos de la tienda.\n',
        'src/pagos.ts': [
          "import { cobrar } from './pasarela'",
          '',
          'export interface Pago {',
          '  id: string',
          '  monto: number',
          "  moneda: 'CLP' | 'USD'",
          '}',
          '',
          '// Cobra un pago y devuelve su comprobante.',
          'export async function procesar(pago: Pago): Promise<string> {',
          '  if (pago.monto <= 0) throw new Error(`Monto inválido: ${pago.monto}`)',
          '  const { comprobante } = await cobrar(pago)',
          '  return comprobante',
          '}',
          ''
        ].join('\n'),
        'src/pasarela.ts': "export async function cobrar(_p: unknown): Promise<{ comprobante: string }> {\n  return { comprobante: 'c-001' }\n}\n",
        'package.json': '{\n  "name": "api-pagos",\n  "version": "2.4.0"\n}\n'
      })
      const reportes = repo(home, 'api-reportes', 'feat/informe-pdf', { 'README.md': '# api-reportes\n' })
      const cambios = repo(home, 'api-cambios', 'master', { 'README.md': '# api-cambios\n' })
      repo(home, 'web-tienda', 'feat/pago-tarjeta', { 'README.md': '# web-tienda\n' })
      mkdirSync(join(home, '.llavero-falso'))
      writeFileSync(join(home, '.llavero-falso', 'termia_gitlab__GITLAB_TOKEN'), PAT)
      writeFileSync(
        join(userData, 'gitlab-seguimiento.json'),
        JSON.stringify({
          version: 1,
          carpetas: {
            [pagos]: {
              seguidos: [
                { clon: reportes, proyecto: 'acme/api-reportes' },
                { clon: cambios, proyecto: 'acme/api-cambios' }
              ],
              ocultos: []
            }
          }
        })
      )
      writeFileSync(
        join(userData, 'claude-statusline.json'),
        JSON.stringify({ rate_limits: { five_hour: { used_percentage: 38 }, seven_day: { used_percentage: 21 } } })
      )
    }
  })
  await app.evaluate(({ BrowserWindow }) => {
    const w = BrowserWindow.getAllWindows()[0]
    w?.setSize(1440, 880)
    w?.center()
  })
  return { app, win, server: gitlab.server }
}

test('capturas del README', async () => {
  const { app, win, server } = await preparar()
  mkdirSync(SALIDA, { recursive: true })
  const tabActiva = win.locator('[data-testid="tab"][data-active="true"]')

  // Dos consolas: la tienda web y la API de pagos (la activa). Se escribe
  // recién con el prompt a la vista, para que nada aparezca antes que él.
  await expect(win.locator(ACTIVE_ROWS)).toContainText('%')
  await typeInConsole(win, 'cd ~/proyectos/web-tienda && git log --oneline -1\n')
  await expect(tabActiva).toContainText('web-tienda')
  await clickMenu(app, 'new-console')
  await expect(win.locator(ACTIVE_ROWS)).toContainText('%')
  await typeInConsole(win, 'clear; cd ~/proyectos/api-pagos\n')
  await expect(tabActiva).toContainText('api-pagos')
  await typeInConsole(win, 'git status -sb && ls src\n')

  // 1. La vista GitLab con lo que se mueve en los repos de las consolas.
  await win.getByRole('button', { name: 'GitLab' }).click()
  const vista = win.locator('[data-testid="view-gitlab"]')
  // El grupo de la consola activa abierto; el de la tienda web, plegado con su resumen.
  await expect(vista.locator('[data-testid="gitlab-group"][data-open="false"]')).toHaveCount(1)
  await expect(vista.locator('[data-testid="gitlab-repo"]')).toHaveCount(3)
  await expect(vista.locator('[data-testid="gitlab-job-failed"]')).toContainText('test-unit')
  await expect(win.getByTestId('statusbar-gitlab')).toBeVisible()
  await vista.locator('[data-testid="gitlab-security"]').first().click()
  await expect(vista.locator('[data-testid="gitlab-findings"]')).toBeVisible()
  await win.waitForTimeout(800)
  await win.screenshot({ path: join(SALIDA, 'gitlab.png') })

  // 2. La vista Consolas.
  await win.getByRole('button', { name: 'Consolas', exact: true }).click()
  await expect(win.locator('[data-testid="view-consoles"]')).toBeVisible()
  await win.waitForTimeout(500)
  await win.screenshot({ path: join(SALIDA, 'consolas.png') })

  // 3. El panel de herramientas con un archivo abierto en el editor.
  await clickMenu(app, 'toggle-tools-panel')
  const explorador = win.locator('.tools')
  await explorador.getByText('src', { exact: true }).click()
  await explorador.getByText('pagos.ts', { exact: true }).click()
  await expect(win.locator('[data-testid="editor"][data-active="true"]')).toHaveAttribute('data-state', 'ok')
  await win.waitForTimeout(500)
  await win.screenshot({ path: join(SALIDA, 'editor.png') })

  server.close()
  await closeApp(app)
})
