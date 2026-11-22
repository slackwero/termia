import { describe, expect, it, vi } from 'vitest'
import type { RunResult } from '../../src/main/exec/run'
import { PortsService } from '../../src/main/ports/PortsService'
import { InvalidInputError } from '../../src/main/validate'
import type { ConfigResult } from '../../src/main/config/localConfig'

const ok = (stdout = ''): RunResult => ({ code: 0, stdout, stderr: '', timedOut: false, canceled: false, error: null })
const LSOF_OUT = 'p300\ncnode\nn*:3000\np900\ncpython\nn127.0.0.1:8000\n'
const PS_OUT = '  300   200 node\n  200   100 zsh\n  100     1 login\n  900     1 python\n'
const RULES = [
  'ON TCP 8080 -> 192.168.0.5:8080 dev-8080',
  'ON TCP 443 -> 192.168.0.9:443 web [protegida]',
  'ON TCP 8000:8010 -> 192.168.0.5:8000 rango'
].join('\n')

function config(forward = true): ConfigResult {
  return {
    error: null,
    config: {
      services: [],
      gitlab: { secret: 'gitlab', hosts: [] },
      portForward: forward
        ? { list: ['rtr', 'listar'], open: ['rtr', 'abrir', '{puerto}'], close: ['rtr', 'cerrar', '{puerto}'] }
        : null
    }
  }
}

function make(opts: { forward?: boolean; resolveError?: string } = {}) {
  const run = vi.fn(async (file: string, args: string[], _o?: unknown): Promise<RunResult> => {
    if (file === '/usr/sbin/lsof') return ok(LSOF_OUT)
    if (file === '/bin/ps') return ok(PS_OUT)
    if (file === '/bin/kill') return ok()
    if (args[0] === 'listar') return ok(RULES)
    return ok('hecho')
  })
  const tools = {
    env: async () => ({ PATH: '/bin' }),
    which: async () => '/x/rtr',
    resolve: async (spec: string[]) =>
      opts.resolveError ? { error: opts.resolveError } : { file: '/x/' + spec[0], args: spec.slice(1) }
  }
  const service = new PortsService({
    run: run as never,
    tools,
    loadConfig: async () => config(opts.forward ?? true),
    shellPids: () => new Map([['c1', 100]])
  })
  return { service, run }
}

describe('PortsService', () => {
  it('list corre lsof con los argumentos exactos y asigna la consola', async () => {
    const { service, run } = make()
    const ports = await service.list()
    const call = run.mock.calls.find((c) => c[0] === '/usr/sbin/lsof')!
    expect(call[1]).toEqual(['-nP', '-iTCP', '-sTCP:LISTEN', '-F', 'pcn'])
    expect(call[2]).toMatchObject({ timeoutMs: 5000 })
    expect(ports.map((p) => [p.port, p.exposure, p.consoleId])).toEqual([[3000, 'all', 'c1'], [8000, 'local', null]])
  })

  it('kill rechaza un pid que no salió en el último list y termina el que sí', async () => {
    const { service, run } = make()
    await expect(service.kill(300)).rejects.toBeInstanceOf(InvalidInputError)
    await service.list()
    await service.kill(300)
    expect(run).toHaveBeenLastCalledWith('/bin/kill', ['-TERM', '300'], expect.anything())
    await expect(service.kill(301)).rejects.toBeInstanceOf(InvalidInputError)
  })

  it('routerOpen llena {puerto}, usa 90 s y devuelve las reglas', async () => {
    const { service, run } = make()
    const r = await service.routerOpen(3000)
    const open = run.mock.calls.find((c) => c[1][0] === 'abrir')!
    expect(open[1]).toEqual(['abrir', '3000'])
    expect(open[2]).toMatchObject({ timeoutMs: 90000 })
    expect(r.ok).toBe(true)
    expect(r.rules).toHaveLength(3)
    await expect(service.routerOpen(0)).rejects.toBeInstanceOf(InvalidInputError)
  })

  it('routerClose solo cierra reglas no protegidas del último listado', async () => {
    const { service, run } = make()
    await expect(service.routerClose(8080)).rejects.toBeInstanceOf(InvalidInputError)
    await service.routerList()
    await expect(service.routerClose(443)).rejects.toBeInstanceOf(InvalidInputError)
    await expect(service.routerClose(8000)).rejects.toBeInstanceOf(InvalidInputError)
    await expect(service.routerClose(9999)).rejects.toBeInstanceOf(InvalidInputError)
    expect(run.mock.calls.some((c) => c[1][0] === 'cerrar')).toBe(false)
    const r = await service.routerClose(8080)
    expect(r.ok).toBe(true)
    expect(run.mock.calls.some((c) => c[1][0] === 'cerrar' && c[1][1] === '8080')).toBe(true)
  })

  it('sin portForward no está configurado y las acciones lanzan', async () => {
    const { service } = make({ forward: false })
    expect(await service.routerConfigured()).toBe(false)
    await expect(service.routerList()).rejects.toBeInstanceOf(InvalidInputError)
    await expect(service.routerOpen(80)).rejects.toBeInstanceOf(InvalidInputError)
    await expect(service.routerClose(80)).rejects.toBeInstanceOf(InvalidInputError)
  })

  it('un listar cuyo ejecutable no existe da ok: false con un mensaje claro', async () => {
    const { service, run } = make({ resolveError: 'No encontré «x» en el PATH' })
    const r = await service.routerList()
    expect(r).toMatchObject({ ok: false, rules: null, error: 'No encontré «x» en el PATH' })
    expect(run).not.toHaveBeenCalled()
  })
})
