import { describe, expect, it, vi } from 'vitest'
import { EMPTY_CONFIG, type ServiceConfig } from '../../src/main/config/localConfig'
import type { RunResult } from '../../src/main/exec/run'
import type { ToolEnv } from '../../src/main/exec/toolEnv'
import { ServicesManager } from '../../src/main/system/ServicesManager'
import { InvalidInputError } from '../../src/main/validate'

const res = (o: Partial<RunResult> = {}): RunResult => ({
  code: 0,
  stdout: '',
  stderr: '',
  timedOut: false,
  canceled: false,
  error: null,
  ...o
})

const svc = (o: Partial<ServiceConfig> = {}): ServiceConfig => ({
  name: 'demo',
  status: ['est'],
  start: ['on'],
  stop: ['off'],
  detail: ['det'],
  ...o
})

function setup(services: ServiceConfig[], run: (file: string, args: string[], o: any) => Promise<RunResult>) {
  const runMock = vi.fn(run)
  const tools: ToolEnv = {
    env: async () => ({ PATH: '/x' }),
    which: async () => null,
    resolve: async (spec) =>
      spec[0] === 'noexiste' ? { error: 'No encontré «noexiste» en el PATH' } : { file: `/bin/${spec[0]}`, args: spec.slice(1) }
  }
  const onChange = vi.fn()
  const m = new ServicesManager({
    run: runMock as never,
    tools,
    loadConfig: async () => ({ config: { ...EMPTY_CONFIG, services }, error: null }),
    onChange
  })
  return { m, runMock, onChange }
}

describe('ServicesManager', () => {
  it('refresh(): código 0 es «on», otro código es «off»', async () => {
    const { m, runMock } = setup([svc({ name: 'a' }), svc({ name: 'b', status: ['otro'] })], async (file) =>
      res({ code: file === '/bin/est' ? 0 : 1 })
    )
    await m.refresh()
    expect(m.statuses().map((s) => s.state)).toEqual(['on', 'off'])
    expect(runMock.mock.calls[0]![2]).toMatchObject({ timeoutMs: 5000 })
  })
  it('un vencimiento da «unknown» con lastError', async () => {
    const { m } = setup([svc()], async () => res({ code: null, timedOut: true }))
    await m.refresh()
    expect(m.statuses()[0]).toMatchObject({ state: 'unknown', lastError: expect.stringContaining('tiempo') })
  })
  it('Foco 3: un ejecutable inexistente deja el mensaje claro y no se lanza nada', async () => {
    const { m, runMock } = setup([svc({ status: ['noexiste'] })], async () => res())
    await m.refresh()
    expect(m.statuses()[0]).toMatchObject({ state: 'unknown', lastError: 'No encontré «noexiste» en el PATH', busy: false })
    expect(runMock).not.toHaveBeenCalled()
  })
  it('act(start): 60 s, marca busy, avisa y luego refresca', async () => {
    let busyDuring: boolean | undefined
    let m!: ServicesManager
    const calls: string[] = []
    const s = setup([svc()], async (file, _a, o) => {
      calls.push(file)
      if (file === '/bin/on') {
        busyDuring = m.statuses()[0]!.busy
        expect(o.timeoutMs).toBe(60000)
      }
      return res({ code: 0 })
    })
    m = s.m
    await m.refresh()
    s.onChange.mockClear()
    await m.act(0, 'start')
    expect(busyDuring).toBe(true)
    expect(m.statuses()[0]!.busy).toBe(false)
    expect(s.onChange).toHaveBeenCalled()
    expect(calls).toEqual(['/bin/est', '/bin/on', '/bin/est'])
  })
  it('act(start) que falla deja el error', async () => {
    const { m } = setup([svc()], async (file) => (file === '/bin/on' ? res({ code: 2, stderr: 'boom' }) : res({ code: 1 })))
    await m.refresh()
    await m.act(0, 'start')
    expect(m.statuses()[0]).toMatchObject({ state: 'off', lastError: 'boom' })
  })
  it('act(detail): 15 s y guarda el detalle limpio', async () => {
    const { m, runMock } = setup([svc()], async (file) =>
      file === '/bin/det' ? res({ stdout: '\x1b[31mhola\x1b[0m' }) : res()
    )
    await m.refresh()
    await m.act(0, 'detail')
    expect(runMock.mock.calls.find((c) => c[0] === '/bin/det')![2]).toMatchObject({ timeoutMs: 15000 })
    expect(m.statuses()[0]!.detail).toBe('hola')
  })
  it('un servicio sin start: canStart falso y act lanza InvalidInputError', async () => {
    const { m } = setup([svc({ start: null })], async () => res())
    await m.refresh()
    expect(m.statuses()[0]).toMatchObject({ canStart: false, canStop: true, canDetail: true })
    await expect(m.act(0, 'start')).rejects.toBeInstanceOf(InvalidInputError)
    await expect(m.act(5, 'stop')).rejects.toBeInstanceOf(InvalidInputError)
  })
  it('Foco 4: dispose() cancela la acción en curso', async () => {
    let signal: AbortSignal | undefined
    const { m } = setup([svc()], async (file, _a, o) => {
      if (file === '/bin/on') {
        signal = o.signal
        return new Promise<RunResult>((r) => o.signal.addEventListener('abort', () => r(res({ code: null, canceled: true }))))
      }
      return res()
    })
    await m.refresh()
    const p = m.act(0, 'start')
    await new Promise((r) => setTimeout(r, 10))
    m.dispose()
    await p
    expect(signal!.aborted).toBe(true)
    expect(m.statuses()[0]!.busy).toBe(false)
  })
})
