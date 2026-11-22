import { describe, expect, it, vi } from 'vitest'
import type { RunResult } from '../../src/main/exec/run'
import type { LocalConfig } from '../../src/main/config/localConfig'
import { ForgeService } from '../../src/main/forge/ForgeService'

const res = (o: Partial<RunResult> = {}): RunResult => ({ code: 0, stdout: '', stderr: '', timedOut: false, canceled: false, error: null, ...o })

function make(o: { remote?: RunResult; gitlab?: Partial<LocalConfig['gitlab']>; token?: RunResult; ghBin?: string | null; overrides?: object; fetch?: unknown } = {}) {
  const run = vi.fn(async (file: string, args: string[]): Promise<RunResult> => {
    if (file === 'git') return o.remote ?? res({ stdout: 'git@github.com:a/b.git\n' })
    if (args[0] === 'find-generic-password') return o.token ?? res({ stdout: 'tok\n' })
    if (args[0] === 'pr') return res({ stdout: '[]' })
    return res({ stdout: '[]' })
  })
  const fetchFn = o.fetch ?? vi.fn(async () => new Response('[]'))
  let t = 1000
  const service = new ForgeService({
    run: run as never,
    tools: { env: async () => ({ PATH: '/bin' }), which: async () => (o.ghBin === undefined ? '/x/gh' : o.ghBin), resolve: async () => ({ error: 'x' }) },
    loadConfig: async () => ({ error: null, config: { services: [], portForward: null, gitlab: { secret: 'gitlab', hosts: [], ...o.gitlab } } }),
    overrides: o.overrides ?? {},
    fetch: fetchFn as never,
    now: () => t
  })
  return { service, run, fetchFn, advance: (ms: number) => (t += ms) }
}

describe('ForgeService', () => {
  it('lee el remoto origin de la carpeta', async () => {
    const { service, run } = make()
    const o = await service.overview('/r', 'main')
    expect(run).toHaveBeenCalledWith('git', ['-C', '/r', 'remote', 'get-url', 'origin'], expect.anything())
    expect(o.status).toBe('ok')
  })
  it('sin remoto da no-remote y con host desconocido unsupported', async () => {
    expect((await make({ remote: res({ code: 2 }) }).service.overview('/r', null)).status).toBe('no-remote')
    expect((await make({ remote: res({ stdout: 'https://bitbucket.org/a/b' }) }).service.overview('/r', null)).status).toBe('unsupported')
    expect((await make({ remote: res({ stdout: 'file:///x' }) }).service.overview('/r', null)).status).toBe('unsupported')
  })
  it('en GitHub sin gh pide instalarlo', async () => {
    const o = await make({ ghBin: null }).service.overview('/r', 'm')
    expect(o).toEqual({ status: 'needs-auth', kind: 'github', message: 'Instala gh y corre gh auth login para ver los PR' })
  })
  it('usa ghBin de TestOverrides', async () => {
    const { service, run } = make({ overrides: { ghBin: '/falso/gh' } })
    await service.overview('/r', null)
    expect(run).toHaveBeenCalledWith('/falso/gh', expect.any(Array), expect.anything())
  })
  it('en GitLab sin token pide guardarlo, adaptado al nombre del secreto', async () => {
    const remote = res({ stdout: 'git@gitlab.com:a/b.git' })
    expect(await make({ remote, token: res({ code: 44 }) }).service.overview('/r', 'm')).toEqual({
      status: 'needs-auth',
      kind: 'gitlab',
      message: 'Guarda un token de solo lectura con: termia-secreto guardar gitlab GITLAB_TOKEN'
    })
    const o = await make({ remote, token: res({ code: 44 }), gitlab: { secret: 'otro' } }).service.overview('/r', 'm')
    expect(o).toMatchObject({ message: 'Guarda un token de solo lectura con: termia-secreto guardar otro GITLAB_TOKEN' })
  })
  it('GitLab usa https://host/api/v4, o la base de prueba, y el security de prueba', async () => {
    const remote = res({ stdout: 'https://gitlab.com/a/b.git' })
    const a = make({ remote })
    await a.service.overview('/r', null)
    expect(String((a.fetchFn as ReturnType<typeof vi.fn>).mock.calls[0]![0])).toMatch(/^https:\/\/gitlab\.com\/api\/v4\/projects\/a%2Fb\/merge_requests/)
    const b = make({ remote, overrides: { gitlabApiBase: 'http://127.0.0.1:9/api/v4', securityBin: '/falso/security' } })
    await b.service.overview('/r', null)
    expect(String((b.fetchFn as ReturnType<typeof vi.fn>).mock.calls[0]![0])).toMatch(/^http:\/\/127\.0\.0\.1:9\/api\/v4\//)
    expect(b.run).toHaveBeenCalledWith('/falso/security', expect.any(Array), expect.anything())
  })
  it('un host con «gitlab» que no está en la lista no recibe el token', async () => {
    const remote = res({ stdout: 'git@gitlab.example.org:a/b.git' })
    const { service, run, fetchFn } = make({ remote })
    expect(await service.overview('/r', 'm')).toEqual({
      status: 'unsupported',
      message: 'Para usar tu token con gitlab.example.org, agrégalo a gitlab.hosts en config.json'
    })
    expect(run.mock.calls.filter((c) => c[1][0] === 'find-generic-password')).toHaveLength(0)
    expect(fetchFn).not.toHaveBeenCalled()
  })
  it('gitlab.com y un host listado siguen el flujo normal', async () => {
    const a = make({ remote: res({ stdout: 'git@gitlab.com:a/b.git' }) })
    expect((await a.service.overview('/r', 'm')).status).toBe('ok')
    const b = make({ remote: res({ stdout: 'git@gitlab.example.org:a/b.git' }), gitlab: { hosts: ['gitlab.example.org'] } })
    expect((await b.service.overview('/r', 'm')).status).toBe('ok')
  })
  it('needs-auth no se guarda en caché', async () => {
    const { service, run } = make({ remote: res({ stdout: 'git@gitlab.com:a/b.git' }), token: res({ code: 44 }) })
    await service.overview('/r', 'm')
    await service.overview('/r', 'm')
    expect(run.mock.calls.filter((c) => c[1][0] === 'find-generic-password')).toHaveLength(2)
  })
  it('un host de config.json cuenta como GitLab', async () => {
    const remote = res({ stdout: 'git@code.interno.net:a/b.git' })
    expect((await make({ remote, gitlab: { hosts: ['code.interno.net'] } }).service.overview('/r', null)).status).toBe('ok')
  })
  it('guarda 15 s por raíz y rama', async () => {
    const { service, run, advance } = make()
    await service.overview('/r', 'm')
    await service.overview('/r', 'm')
    expect(run.mock.calls.filter((c) => c[0] === 'git')).toHaveLength(1)
    await service.overview('/r', 'otra')
    expect(run.mock.calls.filter((c) => c[0] === 'git')).toHaveLength(2)
    advance(15_001)
    await service.overview('/r', 'm')
    expect(run.mock.calls.filter((c) => c[0] === 'git')).toHaveLength(3)
  })
  it('con fresh salta el caché de 15 s', async () => {
    const { service, run } = make()
    await service.overview('/r', 'm')
    await service.overview('/r', 'm', { fresh: true })
    expect(run.mock.calls.filter((c) => c[0] === 'git')).toHaveLength(2)
  })
  it('al guardar desaloja las entradas vencidas', async () => {
    const { service, advance } = make()
    await service.overview('/a', 'm')
    await service.overview('/b', 'm')
    advance(15_001)
    await service.overview('/c', 'm')
    expect((service as unknown as { cache: Map<string, unknown> }).cache.size).toBe(1)
  })
  it('host de GitLab sin listar: si config.json tiene un error en gitlab, lo menciona', async () => {
    const remote = res({ stdout: 'git@code.gitlab.example:a/b.git' })
    const { service } = make({ remote })
    ;(service as unknown as { d: { loadConfig: unknown } }).d.loadConfig = async () => ({
      error: 'gitlab: hosts debe ser una lista de nombres de host',
      config: { services: [], portForward: null, gitlab: { secret: 'gitlab', hosts: [] } }
    })
    const o = await service.overview('/r', null)
    expect(o).toMatchObject({ status: 'unsupported' })
    expect((o as { message: string }).message).toContain('gitlab: hosts debe ser una lista de nombres de host')
  })
})
