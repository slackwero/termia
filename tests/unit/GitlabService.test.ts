import { createServer } from 'node:net'
import { describe, expect, it, vi } from 'vitest'
import type { ConfigResult } from '../../src/main/config/localConfig'
import type { RunResult } from '../../src/main/exec/run'
import { GitlabService } from '../../src/main/gitlab/GitlabService'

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
function fakeGitlab(o: { refreshFails?: boolean; firstAccessRejected?: boolean; forbidden?: boolean; tokenGate?: Promise<void> } = {}) {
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
    return json([{ title: 'Uno', references: { full: 'g/p!1' }, web_url: 'https://gitlab.com/g/p/-/merge_requests/1', draft: true }])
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

async function make(o: { configError?: string | null; focusApp?: () => void; appId?: string | null; items?: Record<string, string>; gitlab?: Parameters<typeof fakeGitlab>[0] } = {}) {
  const port = await freePort()
  const gitlab = fakeGitlab(o.gitlab)
  const security = fakeSecurity(o.items)
  const opened: string[] = []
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
    now: () => now
  })
  // Hace de navegador: vuelve al /callback con el state de la URL que se abrió.
  const browserReturns = async (params: Record<string, string> = { code: 'c0d1g0' }) => {
    await vi.waitFor(() => expect(opened.length).toBeGreaterThan(0))
    const state = new URL(opened.at(-1)!).searchParams.get('state')!
    const q = new URLSearchParams({ ...params, state })
    return fetch(`http://127.0.0.1:${port}/callback?${q.toString()}`)
  }
  return { service, gitlab, security, opened, port, browserReturns, advance: (ms: number) => (now += ms) }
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
    expect(r).toMatchObject({ ok: true, overview: { status: 'ok', user: 'prueba', via: 'oauth', mrs: [{ reference: 'g/p!1', draft: true }] } })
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
