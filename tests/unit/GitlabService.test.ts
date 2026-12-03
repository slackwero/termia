import { createServer } from 'node:net'
import { describe, expect, it, vi } from 'vitest'
import type { ConfigResult } from '../../src/main/config/localConfig'
import type { RunResult } from '../../src/main/exec/run'
import type { LinkedGroup, LinkedRepo } from '../../src/main/gitlab/ConsoleLinks'
import { GitlabService, REPOS_PER_ROUND } from '../../src/main/gitlab/GitlabService'
import { PipelineWatch, type PipelineNotice } from '../../src/main/gitlab/PipelineWatch'
import type { JobExplainRequest } from '../../src/shared/explain'
import type { GitlabRepoBlock } from '../../src/shared/gitlab'

const SECURITY = '/falso/security'
const BASE = 'https://gitlab.test'
const APP = 'app0123456789abcdef'
const PAT = 'glpat-prueba-valido-1234567890'
const ok = (stdout = ''): RunResult => ({ code: 0, stdout, stderr: '', timedOut: false, canceled: false, error: null })
const missing: RunResult = { code: 44, stdout: '', stderr: 'not found', timedOut: false, canceled: false, error: null }
const json = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status })

function freePort(): Promise<number> {
  return new Promise((done) => {
    const s = createServer()
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address() as { port: number }
      s.close(() => done(port))
    })
  })
}

// Un GitLab falso: emite tokens numerados y solo acepta el último de acceso.
function fakeGitlab(
  o: { refreshFails?: boolean; firstAccessRejected?: boolean; forbidden?: boolean; tokenGate?: Promise<void>; routes?: (u: URL) => Response | null } = {}
) {
  let n = 0
  let current = ''
  let rejectedOnce = false
  const revoked: string[] = []
  const issue = () => {
    n++
    current = `acceso-prueba-${n}-0123456789`
    return json({ access_token: current, refresh_token: `renovar-prueba-${n}-0123456789`, expires_in: 7200 })
  }
  const fetchFn = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    const u = String(url)
    const body = Object.fromEntries(new URLSearchParams(String(init?.body ?? '')))
    if (u === `${BASE}/oauth/token`) {
      await o.tokenGate
      if (body.grant_type === 'refresh_token' && o.refreshFails) return json({ error: 'invalid_grant' }, 400)
      return issue()
    }
    if (u === `${BASE}/oauth/revoke`) {
      revoked.push(body.token!)
      return json({})
    }
    const headers = (init?.headers ?? {}) as Record<string, string>
    const authorized = headers.Authorization === `Bearer ${current}` || headers['PRIVATE-TOKEN'] === PAT
    if (o.firstAccessRejected && !rejectedOnce && headers.Authorization) {
      rejectedOnce = true
      return json({}, 401)
    }
    if (!authorized) return json({}, 401)
    if (o.forbidden) return json({}, 403)
    if (u.endsWith('/api/v4/user')) return json({ username: 'prueba' })
    return o.routes?.(new URL(u)) ?? json({}, 404)
  })
  return { fetchFn, revoked, issued: () => n }
}

// Un `security` falso con ítems por servicio y cuenta.
function fakeSecurity(initial: Record<string, string> = {}) {
  const items = new Map(Object.entries(initial))
  const run = vi.fn(async (file: string, args: string[], o?: { input?: string }): Promise<RunResult> => {
    if (file !== SECURITY) throw new Error(`programa inesperado ${file}`)
    const flag = (name: string, from: string[]) => from[from.indexOf(name) + 1]!
    if (args[0] === 'find-generic-password') {
      const v = items.get(`${flag('-s', args)}|${flag('-a', args)}`)
      return v ? ok(v + '\n') : missing
    }
    if (args[0] === '-i') {
      const words = (o?.input ?? '').trim().split(' ')
      items.set(`${flag('-s', words)}|${flag('-a', words)}`, flag('-w', words))
      return ok()
    }
    if (args[0] === 'delete-generic-password') {
      items.delete(`${flag('-s', args)}|${flag('-a', args)}`)
      return ok()
    }
    throw new Error(`argumentos inesperados ${args.join(' ')}`)
  })
  return { run, items }
}

interface MakeOpts {
  configError?: string | null
  focusApp?: () => void
  appId?: string | null
  items?: Record<string, string>
  gitlab?: Parameters<typeof fakeGitlab>[0]
  groups?: () => LinkedGroup[]
  hidden?: Record<string, string[]>
  folders?: Record<string, string>
  picked?: string | null
  watching?: ReturnType<PipelineWatch['watching']>
  load?: (repo: LinkedRepo, project: { id: number; path: string; name: string }) => Promise<GitlabRepoBlock>
}

const blockFor = (repo: LinkedRepo, project: { id: number; path: string; name: string }): GitlabRepoBlock => ({
  projectPath: project.path,
  projectId: project.id,
  name: project.name,
  origin: repo.origin,
  clone: repo.clone,
  branch: repo.branch,
  lastActive: repo.lastActive,
  missing: false,
  deferred: false,
  error: null,
  mrs: [],
  pipelines: [],
  branchPipeline: null,
  branchMr: null
})

async function make(o: MakeOpts = {}) {
  const port = await freePort()
  const gitlab = fakeGitlab(o.gitlab)
  const security = fakeSecurity(o.items)
  const opened: string[] = []
  const followed: Array<{ folder: string; clone: string; project: string }> = []
  const hid: Array<{ folder: string; project: string }> = []
  const explained: JobExplainRequest[] = []
  const notices: PipelineNotice[] = []
  const loads: Array<{ project: string; fresh: boolean }> = []
  const watch = new PipelineWatch({ notify: (n) => notices.push(n) })
  let now = 1_000_000
  const config: ConfigResult = {
    error: o.configError ?? null,
    config: { services: [], portForward: null, gitlab: { secret: 'gitlab', appId: o.appId === undefined ? APP : o.appId } }
  }
  const service = new GitlabService({
    run: security.run as never,
    tools: { env: async () => ({}), which: async () => null, resolve: async () => ({ error: 'x' }) },
    loadConfig: async () => config,
    overrides: { securityBin: SECURITY, gitlabBase: BASE, gitlabCallbackPort: port },
    openExternal: (url) => opened.push(url),
    focusApp: o.focusApp ?? vi.fn(),
    fetch: gitlab.fetchFn as never,
    now: () => now,
    links: { groups: async () => (o.groups ? o.groups() : []), folderOf: async (id: string) => o.folders?.[id] ?? null },
    activity: {
      load: vi.fn(async (_api, _user, repo: LinkedRepo, project: { id: number; path: string; name: string }, opts?: { fresh?: boolean }) => {
        loads.push({ project: project.path, fresh: opts?.fresh === true })
        return o.load ? o.load(repo, project) : blockFor(repo, project)
      })
    },
    watch,
    follows: {
      follow: vi.fn(async (folder: string, clone: string, project: string) => void followed.push({ folder, clone, project })),
      hide: vi.fn(async (folder: string, project: string) => void hid.push({ folder, project })),
      hidden: (folder: string) => new Set(o.hidden?.[folder] ?? [])
    },
    repos: {
      resolve: async (p: string) =>
        p === '/u/clon-github' ? { root: p, branch: 'main', project: null } : p.startsWith('/u/') ? { root: p, branch: 'main', project: `grupo/${p.split('/').pop()}` } : null
    },
    explain: vi.fn(async (r: JobExplainRequest) => {
      explained.push(r)
      return 'explicacion-1'
    }),
    pickFolder: async () => (o.picked === undefined ? null : o.picked)
  })
  // Hace de navegador: vuelve al /callback con el state de la URL que se abrió.
  const browserReturns = async (params: Record<string, string> = { code: 'c0d1g0' }) => {
    await vi.waitFor(() => expect(opened.length).toBeGreaterThan(0))
    const state = new URL(opened.at(-1)!).searchParams.get('state')!
    const q = new URLSearchParams({ ...params, state })
    return fetch(`http://127.0.0.1:${port}/callback?${q.toString()}`)
  }
  return { service, gitlab, security, opened, port, browserReturns, advance: (ms: number) => (now += ms), followed, hid, explained, notices, watch, loads }
}

const REFRESH_KEY = 'termia:gitlab-oauth|GITLAB_REFRESH'
const PAT_KEY = 'termia:gitlab|GITLAB_TOKEN'

describe('GitlabService', () => {
  it('sin nada guardado está desconectado y dice si se puede conectar', async () => {
    expect(await (await make()).service.overview()).toEqual({ status: 'disconnected', canConnect: true, configError: null })
    expect(await (await make({ appId: null })).service.overview()).toEqual({ status: 'disconnected', canConnect: false, configError: null })
  })

  it('los errores de la sección gitlab de config.json llegan en el estado; los de otras secciones no', async () => {
    const configError = 'servicio 2: el nombre tiene caracteres de control; gitlab: aplicacion debe ser el Application ID de gitlab.com'
    expect(await (await make({ appId: null, configError })).service.overview()).toEqual({
      status: 'disconnected',
      canConnect: false,
      configError: 'gitlab: aplicacion debe ser el Application ID de gitlab.com'
    })
    const rejected = await make({ appId: null, configError, items: { [PAT_KEY]: 'glpat-prueba-vencido-123456789' } })
    expect(await rejected.service.overview()).toMatchObject({
      status: 'rejected',
      configError: 'gitlab: aplicacion debe ser el Application ID de gitlab.com'
    })
  })

  it('connect completo: abre GitLab, recibe la vuelta, guarda el refresh por la entrada estándar y lista', async () => {
    const { service, opened, security, browserReturns } = await make()
    const connecting = service.connect()
    const res = await browserReturns()
    const r = await connecting
    expect(r).toMatchObject({ ok: true, overview: { status: 'ok', user: 'prueba', via: 'oauth', groups: [] } })
    expect(await res.text()).toContain('TermIA quedó conectada')
    const url = new URL(opened[0]!)
    expect(url.origin + url.pathname).toBe(`${BASE}/oauth/authorize`)
    expect(url.searchParams.get('client_id')).toBe(APP)
    expect(security.items.get(REFRESH_KEY)).toBe('renovar-prueba-1-0123456789')
    for (const c of security.run.mock.calls) expect(c[1].join(' ')).not.toContain('renovar-prueba')
  })

  it('si focusApp falla, la conexión ya hecha se informa igual y el navegador recibe el éxito una sola vez', async () => {
    const { service, security, browserReturns } = await make({
      focusApp: () => {
        throw new Error('sin ventana')
      }
    })
    const connecting = service.connect()
    const res = await browserReturns()
    expect(await connecting).toMatchObject({ ok: true, overview: { status: 'ok', via: 'oauth' } })
    expect(await res.text()).toContain('TermIA quedó conectada')
    expect(security.items.get(REFRESH_KEY)).toBe('renovar-prueba-1-0123456789')
  })

  it('connect sin Application ID no abre nada', async () => {
    const { service, opened } = await make({ appId: null })
    expect(await service.connect()).toEqual({ ok: false, message: 'Falta gitlab.aplicacion en config.json' })
    expect(opened).toHaveLength(0)
  })

  it('si el usuario no autoriza, connect lo dice y no guarda nada', async () => {
    const { service, security, browserReturns } = await make()
    const connecting = service.connect()
    await browserReturns({ error: 'access_denied' })
    expect(await connecting).toEqual({ ok: false, message: 'Cancelaste la autorización en GitLab' })
    expect(security.items.size).toBe(0)
  })

  it('un segundo connect cancela al primero y usa el puerto sin chocar', async () => {
    const { service, opened, browserReturns } = await make()
    const first = service.connect()
    await vi.waitFor(() => expect(opened).toHaveLength(1))
    const second = service.connect()
    expect(await first).toEqual({ ok: false, message: 'Se canceló la conexión' })
    await vi.waitFor(() => expect(opened).toHaveLength(2))
    await browserReturns()
    expect(await second).toMatchObject({ ok: true })
  })

  it('tres connect casi simultáneos: solo el último sigue vivo y no queda ningún servidor huérfano', async () => {
    const { service, opened, port, browserReturns } = await make()
    const first = service.connect()
    await vi.waitFor(() => expect(opened).toHaveLength(1))
    const second = service.connect()
    const third = service.connect()
    expect(await first).toEqual({ ok: false, message: 'Se canceló la conexión' })
    expect(await second).toEqual({ ok: false, message: 'Se canceló la conexión' })
    await vi.waitFor(() => expect(opened).toHaveLength(2))
    await browserReturns()
    expect(await third).toMatchObject({ ok: true })
    // El puerto quedó libre: nadie sigue escuchando.
    await new Promise<void>((done, fail) => {
      const s = createServer()
      s.once('error', fail)
      s.listen(port, '127.0.0.1', () => s.close(() => done()))
    })
  })

  it('con un refresh guardado renueva, guarda el nuevo y no renueva mientras el acceso sigue vigente', async () => {
    const { service, security, gitlab } = await make({ items: { [REFRESH_KEY]: 'renovar-prueba-viejo-0123456789' } })
    expect(await service.overview()).toMatchObject({ status: 'ok', via: 'oauth' })
    expect(security.items.get(REFRESH_KEY)).toBe('renovar-prueba-1-0123456789')
    await service.overview({ fresh: true })
    expect(gitlab.issued()).toBe(1)
  })

  it('renueva cuando el acceso está por vencer', async () => {
    const { service, gitlab, advance } = await make({ items: { [REFRESH_KEY]: 'renovar-prueba-viejo-0123456789' } })
    await service.overview()
    advance(7200_000 - 30_000)
    await service.overview({ fresh: true })
    expect(gitlab.issued()).toBe(2)
  })

  it('un 401 con acceso vigente renueva una vez y reintenta', async () => {
    const { service, gitlab } = await make({
      items: { [REFRESH_KEY]: 'renovar-prueba-viejo-0123456789' },
      gitlab: { firstAccessRejected: true }
    })
    expect(await service.overview()).toMatchObject({ status: 'ok', user: 'prueba' })
    expect(gitlab.issued()).toBe(2)
  })

  it('si GitLab rechaza la renovación, borra la conexión y queda rechazada', async () => {
    const { service, security } = await make({
      items: { [REFRESH_KEY]: 'renovar-prueba-viejo-0123456789' },
      gitlab: { refreshFails: true }
    })
    expect(await service.overview()).toEqual({ status: 'rejected', canConnect: true, configError: null })
    expect(security.items.has(REFRESH_KEY)).toBe(false)
  })

  it('si otra instancia ya rotó el refresh, un rechazo no lo borra del Llavero', async () => {
    let release!: () => void
    const tokenGate = new Promise<void>((r) => (release = r))
    const { service, security } = await make({
      items: { [REFRESH_KEY]: 'renovar-prueba-viejo-0123456789' },
      gitlab: { refreshFails: true, tokenGate }
    })
    const loading = service.overview()
    await new Promise((r) => setTimeout(r, 20))
    security.items.set(REFRESH_KEY, 'renovar-otra-instancia-0123456789')
    release()
    expect(await loading).toEqual({ status: 'rejected', canConnect: true, configError: null })
    expect(security.items.get(REFRESH_KEY)).toBe('renovar-otra-instancia-0123456789')
  })

  it('sin OAuth usa el token personal de respaldo', async () => {
    const { service } = await make({ items: { [PAT_KEY]: PAT } })
    expect(await service.overview()).toMatchObject({ status: 'ok', via: 'pat', user: 'prueba' })
  })

  it('un token personal rechazado da rejected', async () => {
    const { service } = await make({ items: { [PAT_KEY]: 'glpat-prueba-vencido-123456789' } })
    expect(await service.overview()).toEqual({ status: 'rejected', canConnect: true, configError: null })
  })

  it('un rechazo sin Application ID en la configuración dice que no se puede conectar', async () => {
    const { service } = await make({ appId: null, items: { [PAT_KEY]: 'glpat-prueba-vencido-123456789' } })
    expect(await service.overview()).toEqual({ status: 'rejected', canConnect: false, configError: null })
  })

  it('Desconectar con OAuth revoca y borra solo la conexión OAuth; el token personal queda', async () => {
    const { service, security, gitlab } = await make({
      items: { [REFRESH_KEY]: 'renovar-prueba-viejo-0123456789', [PAT_KEY]: PAT }
    })
    expect(await service.overview()).toMatchObject({ status: 'ok', via: 'oauth' })
    await service.disconnect()
    expect(gitlab.revoked).toEqual(['renovar-prueba-1-0123456789'])
    expect(security.items.has(REFRESH_KEY)).toBe(false)
    expect(security.items.get(PAT_KEY)).toBe(PAT)
    expect(await service.overview()).toMatchObject({ status: 'ok', via: 'pat' })
  })

  it('Desconectar con token personal lo borra', async () => {
    const { service, security } = await make({ items: { [PAT_KEY]: PAT } })
    await service.overview()
    expect(await service.disconnect()).toEqual({ status: 'disconnected', canConnect: true, configError: null })
    expect(security.items.size).toBe(0)
  })

  it('Desconectar durante una renovación revoca el refresh nuevo y no deja la conexión viva', async () => {
    let release!: () => void
    const tokenGate = new Promise<void>((r) => (release = r))
    const { service, security, gitlab } = await make({
      items: { [REFRESH_KEY]: 'renovar-prueba-viejo-0123456789' },
      gitlab: { tokenGate }
    })
    const loading = service.overview()
    await new Promise((r) => setTimeout(r, 20))
    const disconnecting = service.disconnect()
    release()
    await loading
    await disconnecting
    expect(security.items.size).toBe(0)
    expect(gitlab.revoked).toEqual(['renovar-prueba-1-0123456789'])
    expect(await service.overview({ fresh: true })).toEqual({ status: 'disconnected', canConnect: true, configError: null })
  })

  it('un error deja saber por qué vía se conectó y si se puede conectar', async () => {
    const { service } = await make({ items: { [PAT_KEY]: PAT }, gitlab: { forbidden: true } })
    expect(await service.overview()).toEqual({
      status: 'error',
      user: null,
      via: 'pat',
      canConnect: true,
      message: 'El token no tiene permiso para leer GitLab'
    })
  })
})

const FOLDER = '/u/centro'
const repo = (ref: string, origin: LinkedRepo['origin'] = 'claude', extra: Partial<LinkedRepo> = {}): LinkedRepo => ({
  ref,
  origin,
  clone: null,
  branch: null,
  lastActive: 1,
  missing: false,
  ...extra
})
const group = (repos: LinkedRepo[], folder = FOLDER): LinkedGroup => ({ folder, consoleIds: [folder === FOLDER ? 'c1' : `c-${folder}`], own: null, repos })

// Proyectos del GitLab falso: por número o por ruta.
const PROJECTS: Record<string, { id: number; path_with_namespace: string; name: string }> = {}
for (let i = 1; i <= 40; i++) PROJECTS[String(100 + i)] = { id: 100 + i, path_with_namespace: `grupo/repo-${i}`, name: `repo-${i}` }
PROJECTS['85'] = { id: 85, path_with_namespace: 'grupo/oculto', name: 'oculto' }
function projectRoutes(extra: (u: URL) => Response | null = () => null) {
  return (u: URL): Response | null => {
    const m = /^\/api\/v4\/projects\/([^/]+)$/.exec(u.pathname)
    if (m) {
      const key = decodeURIComponent(m[1]!)
      const p = PROJECTS[key] ?? Object.values(PROJECTS).find((x) => x.path_with_namespace === key)
      return p ? json(p) : json({}, 404)
    }
    return extra(u)
  }
}

describe('GitlabService: lo que se mueve en tus consolas', () => {
  it('overview arma grupos con el repo de la carpeta', async () => {
    const { service } = await make({
      items: { [PAT_KEY]: PAT },
      gitlab: { routes: projectRoutes() },
      groups: () => [group([repo('grupo/repo-1', 'folder', { clone: '/u/centro', branch: 'main' })])]
    })
    const o = await service.overview()
    expect(o).toMatchObject({ status: 'ok', groups: [{ folder: FOLDER, consoleIds: ['c1'], repos: [{ projectPath: 'grupo/repo-1', projectId: 101, origin: 'folder', branch: 'main' }] }] })
  })

  it('resuelve un número de proyecto una sola vez', async () => {
    const { service, gitlab } = await make({ items: { [PAT_KEY]: PAT }, gitlab: { routes: projectRoutes() }, groups: () => [group([repo('101')])] })
    await service.overview({ fresh: true })
    await service.overview({ fresh: true })
    expect(gitlab.fetchFn.mock.calls.filter(([u]) => String(u).endsWith('/projects/101'))).toHaveLength(1)
  })

  it('saca los ocultos después de resolver números, y los repetidos', async () => {
    const { service } = await make({
      items: { [PAT_KEY]: PAT },
      gitlab: { routes: projectRoutes() },
      groups: () => [group([repo('grupo/repo-1', 'folder'), repo('85'), repo('101')])],
      hidden: { [FOLDER]: ['grupo/oculto'] }
    })
    const o = await service.overview()
    expect(o.status === 'ok' && o.groups[0]!.repos.map((r) => r.projectPath)).toEqual(['grupo/repo-1'])
  })

  it('un número de Claude que no se puede leer no aparece; uno de la carpeta muestra el error', async () => {
    const { service } = await make({
      items: { [PAT_KEY]: PAT },
      gitlab: { routes: projectRoutes() },
      groups: () => [group([repo('grupo/no-existe', 'folder'), repo('999')])]
    })
    const o = await service.overview()
    expect(o.status === 'ok' && o.groups[0]!.repos.map((r) => [r.projectPath, r.error])).toEqual([['grupo/no-existe', 'No se pudo leer este proyecto']])
  })

  it('un seguido sin clon sale como missing sin consultar GitLab', async () => {
    const { service } = await make({
      items: { [PAT_KEY]: PAT },
      gitlab: { routes: projectRoutes() },
      groups: () => [group([repo('grupo/borrado', 'manual', { clone: '/u/borrado', missing: true })])]
    })
    const o = await service.overview()
    expect(o.status === 'ok' && o.groups[0]!.repos[0]).toMatchObject({ projectPath: 'grupo/borrado', name: 'borrado', missing: true, projectId: null })
  })

  it('carga 8 repos y deja el resto deferred, salvo con expand', async () => {
    const refs = Array.from({ length: 10 }, (_, i) => repo(String(101 + i)))
    const { service } = await make({ items: { [PAT_KEY]: PAT }, gitlab: { routes: projectRoutes() }, groups: () => [group(refs)] })
    let o = await service.overview()
    expect(o.status === 'ok' && o.groups[0]!.repos.map((r) => r.deferred)).toEqual([...Array(8).fill(false), true, true])
    o = await service.overview({ expand: [FOLDER] })
    expect(o.status === 'ok' && o.groups[0]!.repos.every((r) => !r.deferred)).toBe(true)
  })

  it('«y N repos más» carga los de esa carpeta sin pedirle datos frescos a los demás', async () => {
    const { service, loads, advance } = await make({
      items: { [PAT_KEY]: PAT },
      gitlab: { routes: projectRoutes() },
      groups: () => [group(Array.from({ length: 10 }, (_, i) => repo(String(101 + i)))), group([repo('121', 'folder')], '/u/otra')]
    })
    await service.overview()
    loads.length = 0
    advance(1_000)
    const o = await service.overview({ expand: [FOLDER] })
    expect(o.status === 'ok' && o.groups[0]!.repos.every((r) => !r.deferred)).toBe(true)
    expect(loads.filter((l) => l.fresh)).toEqual([])
    expect(loads.map((l) => l.project)).toContain('grupo/repo-10')
  })

  it('el tope de repos es por vuelta: se reparte entre las carpetas y el resto queda deferred', async () => {
    const folders = ['/u/a', '/u/b', '/u/c', '/u/d']
    const groups = folders.map((f, g) => group(Array.from({ length: 8 }, (_, i) => repo(String(101 + g * 8 + i), i === 0 ? 'folder' : 'claude')), f))
    const { service, loads } = await make({ items: { [PAT_KEY]: PAT }, gitlab: { routes: projectRoutes() }, groups: () => groups })
    let o = await service.overview()
    expect(loads).toHaveLength(REPOS_PER_ROUND)
    // Cada carpeta carga primero su propio repo, y después se reparte por igual.
    expect(o.status === 'ok' && o.groups.map((g) => g.repos.filter((r) => !r.deferred).length)).toEqual([6, 6, 6, 6])
    expect(o.status === 'ok' && o.groups.every((g) => !g.repos[0]!.deferred)).toBe(true)
    // Desplegar una carpeta carga todos los suyos, sin quitarle a las demás.
    o = await service.overview({ expand: ['/u/d'] })
    expect(o.status === 'ok' && o.groups.map((g) => g.repos.filter((r) => !r.deferred).length)).toEqual([8, 8, 8, 8])
  })

  it('ocultar un repo deja de vigilar sus pipelines, y vuelve a vigilarlos si otra carpeta lo muestra', async () => {
    const running = { id: 5, projectId: 101, ref: 'master', status: 'running' as const, url: null, updatedAt: null, finishedAt: null, progress: null, failedJobs: [], security: null }
    let groups = [group([repo('101')])]
    const { service, watch } = await make({
      items: { [PAT_KEY]: PAT },
      gitlab: { routes: projectRoutes() },
      groups: () => groups,
      load: async (r, p) => ({ ...blockFor(r, p), pipelines: [running] })
    })
    await service.overview()
    expect(watch.watching().map((w) => w.pipelineId)).toEqual([5])
    await service.hide(FOLDER, 'grupo/repo-1')
    expect(watch.watching()).toEqual([])
    groups = [group([repo('101')], '/u/otra')]
    await service.overview({ regroup: true })
    expect(watch.watching().map((w) => w.pipelineId)).toEqual([5])
  })

  it('una carga que empezó antes de ocultar un repo no lo vuelve a vigilar', async () => {
    const running = { id: 5, projectId: 101, ref: 'master', status: 'running' as const, url: null, updatedAt: null, finishedAt: null, progress: null, failedJobs: [], security: null }
    let gate: (() => void) | null = null
    let slow = false
    const { service, watch } = await make({
      items: { [PAT_KEY]: PAT },
      gitlab: { routes: projectRoutes() },
      groups: () => [group([repo('101')])],
      load: async (r, p) => {
        if (slow) await new Promise<void>((done) => (gate = done))
        return { ...blockFor(r, p), pipelines: [running] }
      }
    })
    await service.overview()
    slow = true
    const pending = service.overview({ fresh: true })
    await vi.waitFor(() => expect(gate).not.toBeNull())
    await service.hide(FOLDER, 'grupo/repo-1')
    gate!()
    await pending
    expect(watch.watching()).toEqual([])
  })

  it('jobLog rechaza un proyecto que no está en las consolas', async () => {
    const { service } = await make({ items: { [PAT_KEY]: PAT }, gitlab: { routes: projectRoutes() }, groups: () => [group([repo('101')])] })
    await service.overview()
    await expect(service.jobLog(555, 1)).rejects.toThrow('Ese proyecto no está en tus consolas')
  })

  it('jobLog oculta un token glpat-, las marcas de sección y los colores', async () => {
    const log = 'section_start:1700000000:step_script\r\u001b[0K\u001b[32mOK\u001b[0m\nexport T=glpat-abcdefghijklmnopqrst\nsection_end:1700000001:step_script\r\u001b[0K\n'
    const { service } = await make({
      items: { [PAT_KEY]: PAT },
      gitlab: { routes: projectRoutes((u) => (u.pathname === '/api/v4/projects/101/jobs/9/trace' ? new Response(log) : null)) },
      groups: () => [group([repo('101')])]
    })
    await service.overview()
    const out = await service.jobLog(101, 9)
    expect(out).toContain('OK\n')
    expect(out).not.toContain('glpat-abcdefghijklmnopqrst')
    expect(out).not.toContain('section_start')
    expect(out).not.toContain('\u001b')
  })

  it('jobLog oculta una clave privada que el final del log empezó a mitad', async () => {
    const log = 'MIIEvQIBADANBgkqhkiG9w0BAQEFAASC\nbm90LXVuYS1jbGF2ZS1yZWFs\n-----END RSA PRIVATE KEY-----\nluego del deploy\n'
    const { service } = await make({
      items: { [PAT_KEY]: PAT },
      gitlab: { routes: projectRoutes((u) => (u.pathname === '/api/v4/projects/101/jobs/9/trace' ? new Response(log) : null)) },
      groups: () => [group([repo('101')])]
    })
    await service.overview()
    const out = await service.jobLog(101, 9)
    expect(out).not.toContain('MIIEvQIBADANBgkqhkiG9w0BAQEFAASC')
    expect(out).not.toContain('bm90LXVuYS1jbGF2ZS1yZWFs')
    expect(out).toContain('luego del deploy')
  })

  it('explainJob arma la pregunta con el job y el final del log', async () => {
    const { service, explained } = await make({
      items: { [PAT_KEY]: PAT },
      gitlab: {
        routes: projectRoutes((u) =>
          u.pathname === '/api/v4/projects/101/jobs/9'
            ? json({ id: 9, name: 'test-unit', stage: 'test', status: 'failed', ref: 'intg' })
            : u.pathname === '/api/v4/projects/101/jobs/9/trace'
              ? new Response('FAILED x')
              : null
        )
      },
      groups: () => [group([repo('101')])]
    })
    await service.overview()
    expect(await service.explainJob(101, 9)).toBe('explicacion-1')
    expect(explained).toEqual([{ project: 'grupo/repo-1', job: 'test-unit', stage: 'test', ref: 'intg', log: 'FAILED x' }])
  })

  it('pipeline agrupa los jobs por etapa y permite el proyecto hijo de un bridge', async () => {
    const { service } = await make({
      items: { [PAT_KEY]: PAT },
      gitlab: {
        routes: projectRoutes((u) => {
          if (u.pathname === '/api/v4/projects/101/pipelines/5/jobs')
            return json([
              { id: 3, name: 'deploy', stage: 'deploy', status: 'created' },
              { id: 2, name: 'test', stage: 'test', status: 'running' },
              { id: 1, name: 'build', stage: 'build', status: 'success' }
            ])
          if (u.pathname === '/api/v4/projects/101/pipelines/5/bridges')
            return json([{ id: 4, name: 'hijo', stage: 'deploy', status: 'running', downstream_pipeline: { id: 70, project_id: 300, status: 'running' } }])
          if (u.pathname === '/api/v4/projects/101/pipelines/5') return json({ id: 5, iid: 2, project_id: 101, ref: 'main', status: 'running' })
          if (u.pathname === '/api/v4/projects/300/pipelines/70/jobs') return json([])
          if (u.pathname === '/api/v4/projects/300/pipelines/70/bridges') return json([])
          if (u.pathname === '/api/v4/projects/300/pipelines/70') return json({ id: 70, project_id: 300, ref: 'main', status: 'running' })
          return null
        })
      },
      groups: () => [group([repo('101')])]
    })
    await service.overview()
    const d = await service.pipeline(101, 5)
    expect(d.stages.map((s) => [s.name, s.jobs.map((j) => j.name)])).toEqual([
      ['build', ['build']],
      ['test', ['test']],
      ['deploy', ['deploy']]
    ])
    expect(d.bridges[0]!.downstream).toMatchObject({ projectId: 300, pipelineId: 70 })
    await expect(service.pipeline(300, 70)).resolves.toMatchObject({ stages: [] })
  })

  it('los hallazgos de un pipeline traen su enlace, o el de la pestaña de seguridad del pipeline', async () => {
    const { service, gitlab } = await make({
      items: { [PAT_KEY]: PAT },
      gitlab: {
        routes: projectRoutes((u) => {
          if (u.pathname === '/api/v4/projects/101/pipelines/5/jobs' || u.pathname === '/api/v4/projects/101/pipelines/5/bridges') return json([])
          if (u.pathname === '/api/v4/projects/101/pipelines/5')
            return json({ id: 5, iid: 2, project_id: 101, ref: 'main', status: 'success', web_url: 'https://gitlab.com/grupo/repo-1/-/pipelines/5' })
          if (u.pathname === '/api/graphql')
            return json({
              data: {
                project: {
                  pipeline: {
                    securityReportFindings: {
                      pageInfo: { hasNextPage: false, endCursor: null },
                      nodes: [
                        { title: 'Con vulnerabilidad', severity: 'HIGH', vulnerability: { webUrl: 'https://gitlab.com/grupo/repo-1/-/security/vulnerabilities/7' } },
                        { title: 'Solo del pipeline', severity: 'LOW', vulnerability: null }
                      ]
                    }
                  }
                }
              }
            })
          return null
        })
      },
      groups: () => [group([repo('101')])]
    })
    const graphqlCalls = (): number => gitlab.fetchFn.mock.calls.filter(([u]) => String(u).endsWith('/api/graphql')).length
    await service.overview()
    // Desplegar el pipeline no espera a los hallazgos: se piden aparte.
    await service.pipeline(101, 5)
    expect(graphqlCalls()).toBe(0)
    const f = await service.findings(101, 5)
    expect(f?.findings.map((x) => x.url)).toEqual([
      'https://gitlab.com/grupo/repo-1/-/security/vulnerabilities/7',
      'https://gitlab.com/grupo/repo-1/-/pipelines/5/security'
    ])
    expect(f?.more).toBe(false)
    // Un pipeline terminado no cambia: la segunda vez no se vuelve a pedir.
    await service.findings(101, 5)
    expect(graphqlCalls()).toBe(1)
    await expect(service.findings(555, 5)).rejects.toThrow('Ese proyecto no está en tus consolas')
  })

  it('el bucle de vigilancia consulta los pipelines vistos y avisa al terminar', async () => {
    let status = 'running'
    const { service, notices, watch } = await make({
      items: { [PAT_KEY]: PAT },
      gitlab: {
        routes: projectRoutes((u) => {
          if (u.pathname === '/api/v4/projects/101/pipelines/5') return json({ id: 5, project_id: 101, ref: 'master', status })
          if (u.pathname === '/api/v4/projects/101/pipelines/5/jobs') return json([{ id: 9, name: 'test-unit', stage: 'test', status: 'failed' }])
          return null
        })
      }
    })
    const p = { id: 5, projectId: 101, ref: 'master', status: 'running' as const, url: null, updatedAt: null, finishedAt: null, progress: null, failedJobs: [], security: null }
    watch.observe([{ pipeline: p, repo: 'repo-1', label: '!3', failedJob: null }])
    await service.watchTick()
    expect(notices).toEqual([])
    status = 'failed'
    await service.watchTick()
    expect(notices).toEqual([
      {
        title: '✗ repo-1: falló el pipeline de !3',
        body: 'test-unit · hace un momento',
        reveal: { pipeline: expect.objectContaining({ id: 5, projectId: 101, ref: 'master', status: 'failed' }), repo: 'repo-1', label: '!3' }
      }
    ])
  })

  it('follow guarda el clon elegido en la carpeta de la consola', async () => {
    const { service, followed } = await make({ items: { [PAT_KEY]: PAT }, folders: { c1: FOLDER }, picked: '/u/vecinos/api-pagos' })
    expect(await service.follow('c1')).toEqual({ ok: true })
    expect(followed).toEqual([{ folder: FOLDER, clone: '/u/vecinos/api-pagos', project: 'grupo/api-pagos' }])
  })

  it('follow con una carpeta que no es clon de gitlab.com da el mensaje', async () => {
    const { service, followed } = await make({ items: { [PAT_KEY]: PAT }, folders: { c1: FOLDER }, picked: '/u/clon-github' })
    expect(await service.follow('c1')).toEqual({ ok: false, message: 'Esa carpeta no es un clon de un repo de gitlab.com' })
    expect(followed).toEqual([])
  })

  it('follow cancelado no dice nada, y con una consola cerrada lo dice', async () => {
    const { service } = await make({ items: { [PAT_KEY]: PAT }, folders: { c1: FOLDER }, picked: null })
    expect(await service.follow('c1')).toEqual({ ok: false })
    expect(await service.follow('c9')).toEqual({ ok: false, message: 'Esa consola ya no está abierta' })
  })

  it('hide solo acepta carpetas de los grupos', async () => {
    const { service, hid } = await make({ items: { [PAT_KEY]: PAT }, gitlab: { routes: projectRoutes() }, groups: () => [group([repo('101')])] })
    await service.overview()
    await service.hide(FOLDER, 'grupo/repo-1')
    expect(hid).toEqual([{ folder: FOLDER, project: 'grupo/repo-1' }])
    await expect(service.hide('/otra', 'grupo/x')).rejects.toThrow('Esa carpeta no está en tus consolas')
  })

  it('pipeline() no espera a una carga del resumen en curso', async () => {
    let gate: (() => void) | null = null
    let slow = false
    const { service } = await make({
      items: { [PAT_KEY]: PAT },
      gitlab: {
        routes: projectRoutes((u) => {
          if (u.pathname === '/api/v4/projects/101/pipelines/5/jobs' || u.pathname === '/api/v4/projects/101/pipelines/5/bridges') return json([])
          if (u.pathname === '/api/v4/projects/101/pipelines/5') return json({ id: 5, project_id: 101, ref: 'main', status: 'running' })
          return null
        })
      },
      groups: () => [group([repo('101')])],
      load: async (r, p) => {
        if (slow) await new Promise<void>((done) => (gate = done))
        return blockFor(r, p)
      }
    })
    await service.overview()
    slow = true
    const pending = service.overview({ fresh: true })
    await vi.waitFor(() => expect(gate).not.toBeNull())
    await expect(service.pipeline(101, 5)).resolves.toMatchObject({ stages: [] })
    gate!()
    await pending
  })

  it('un error pasajero no deja el proyecto marcado: la vuelta siguiente lo vuelve a pedir', async () => {
    let fail = true
    const { service, advance } = await make({
      items: { [PAT_KEY]: PAT },
      gitlab: { routes: (u) => (u.pathname === '/api/v4/projects/grupo%2Frepo-1' && fail ? json({}, 502) : projectRoutes()(u)) },
      groups: () => [group([repo('grupo/repo-1', 'folder')])]
    })
    let o = await service.overview()
    expect(o.status === 'ok' && o.groups[0]!.repos[0]!.error).toBe('No se pudo leer este proyecto')
    fail = false
    advance(6_000)
    o = await service.overview()
    expect(o.status === 'ok' && o.groups[0]!.repos[0]!.error).toBeNull()
  })

  it('un 404 se recuerda, pero Actualizar lo vuelve a intentar', async () => {
    const { service, gitlab, advance } = await make({
      items: { [PAT_KEY]: PAT },
      gitlab: { routes: projectRoutes() },
      groups: () => [group([repo('grupo/no-existe', 'folder')])]
    })
    await service.overview()
    advance(6_000)
    await service.overview()
    const asked = (): number => gitlab.fetchFn.mock.calls.filter(([u]) => String(u).endsWith('/projects/grupo%2Fno-existe')).length
    expect(asked()).toBe(1)
    await service.overview({ fresh: true })
    expect(asked()).toBe(2)
  })

  it('el bucle olvida un pipeline que GitLab ya no tiene', async () => {
    const { service, watch } = await make({ items: { [PAT_KEY]: PAT }, gitlab: { routes: projectRoutes() } })
    const p = { id: 5, projectId: 101, ref: 'master', status: 'running' as const, url: null, updatedAt: null, finishedAt: null, progress: null, failedJobs: [], security: null }
    watch.observe([{ pipeline: p, repo: 'repo-1', label: '!3', failedJob: null }])
    await service.watchTick()
    expect(watch.watching()).toEqual([])
  })

  it('regroup salta el caché del resumen, pero no le pide a los repos datos frescos', async () => {
    let groups = [group([repo('101')])]
    const { service } = await make({ items: { [PAT_KEY]: PAT }, gitlab: { routes: projectRoutes() }, groups: () => groups })
    await service.overview()
    groups = [group([repo('101'), repo('102')])]
    // Dentro de los 5 s del caché, sin regroup sigue lo viejo.
    let o = await service.overview()
    expect(o.status === 'ok' && o.groups[0]!.repos).toHaveLength(1)
    o = await service.overview({ regroup: true })
    expect(o.status === 'ok' && o.groups[0]!.repos).toHaveLength(2)
  })

  it('regroup con una carga en curso espera y hace otra', async () => {
    let groups = [group([repo('101')])]
    let calls = 0
    const { service } = await make({
      items: { [PAT_KEY]: PAT },
      gitlab: { routes: projectRoutes() },
      groups: () => {
        calls++
        return groups
      }
    })
    const first = service.overview()
    // La primera carga ya leyó las consolas cuando aparece la nueva.
    await vi.waitFor(() => expect(calls).toBe(1))
    groups = [group([repo('101'), repo('102')])]
    const second = service.overview({ regroup: true })
    await first
    const o = await second
    expect(o.status === 'ok' && o.groups[0]!.repos).toHaveLength(2)
  })
})

