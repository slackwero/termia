import { describe, expect, it, vi } from 'vitest'
import { CaffeinateManager, type CaffeinateHandle } from '../../src/main/system/CaffeinateManager'
import type { RunResult } from '../../src/main/exec/run'
import { InvalidInputError } from '../../src/main/validate'

const ok = (stdout = ''): RunResult => ({ code: 0, stdout, stderr: '', timedOut: false, canceled: false, error: null })

const PMSET = `Listed by owning process:
   pid 100(caffeinate): [0x1] 00:10:00 PreventUserIdleSystemSleep named: "x"
   pid 200(caffeinate): [0x2] 01:00:00 PreventUserIdleSystemSleep named: "x"
   pid 300(caffeinate): [0x3] 00:00:30 PreventUserIdleSystemSleep named: "x"
   pid 400(Safari): [0x4] 00:00:30 NoDisplaySleepAssertion named: "x"
Kernel Assertions: 0x0
`
const PS = `    1     0 /sbin/launchd
  100     1 /usr/bin/caffeinate
  200     1 /usr/bin/caffeinate
  300   555 /usr/bin/caffeinate
  400     1 /Applications/Safari
  555     1 claude
`

function setup() {
  const exits: Array<() => void> = []
  const handle: CaffeinateHandle = { pid: 100, kill: vi.fn(), onExit: (cb) => exits.push(cb) }
  const spawnCaffeinate = vi.fn(() => handle)
  const run = vi.fn(async (file: string) => (file === '/usr/bin/pmset' ? ok(PMSET) : file === '/bin/ps' ? ok(PS) : ok()))
  const onChange = vi.fn()
  const m = new CaffeinateManager({ spawnCaffeinate, run: run as never, env: async () => ({ PATH: '/x' }), selfPid: 4321, onChange })
  return { onChange, m, handle, spawnCaffeinate, run, exits }
}

describe('CaffeinateManager', () => {
  it('setOn(true) lanza caffeinate una sola vez', () => {
    const { m, spawnCaffeinate } = setup()
    m.setOn(true)
    m.setOn(true)
    expect(spawnCaffeinate).toHaveBeenCalledTimes(1)
    expect(m.isOn()).toBe(true)
  })
  it('vigila a TermIA con -w (le pasa selfPid)', () => {
    const { m, spawnCaffeinate } = setup()
    m.setOn(true)
    expect(spawnCaffeinate).toHaveBeenCalledWith(4321)
  })
  it('setOn(false) lo mata', () => {
    const { m, handle } = setup()
    m.setOn(true)
    m.setOn(false)
    expect(handle.kill).toHaveBeenCalled()
    expect(m.isOn()).toBe(false)
  })
  it('si el proceso muere solo, isOn() pasa a falso', () => {
    const { m, exits, onChange } = setup()
    m.setOn(true)
    exits[0]!()
    expect(m.isOn()).toBe(false)
    expect(onChange).toHaveBeenCalled()
  })
  it('holders() marca el propio, el huérfano y el padre', async () => {
    const { m, run } = setup()
    m.setOn(true)
    const h = await m.holders()
    expect(run).toHaveBeenCalledWith('/usr/bin/pmset', ['-g', 'assertions'], { timeoutMs: 5000, env: { PATH: '/x' } })
    expect(run).toHaveBeenCalledWith('/bin/ps', ['-axo', 'pid=,ppid=,comm='], { timeoutMs: 5000, env: { PATH: '/x' } })
    const by = (pid: number) => h.find((x) => x.pid === pid)!
    expect(by(100)).toMatchObject({ own: true, orphan: false })
    expect(by(200)).toMatchObject({ own: false, orphan: true, parent: 'launchd' })
    expect(by(300)).toMatchObject({ orphan: false, parent: 'claude' })
    expect(by(400).orphan).toBe(false)
  })
  it('terminate() rechaza lo que no es un caffeinate huérfano ajeno', async () => {
    const { m, run } = setup()
    m.setOn(true)
    await expect(m.terminate(200)).rejects.toBeInstanceOf(InvalidInputError) // sin holders() previo
    await m.holders()
    for (const pid of [100, 300, 400, 999]) await expect(m.terminate(pid)).rejects.toBeInstanceOf(InvalidInputError)
    expect(run).not.toHaveBeenCalledWith('/bin/kill', expect.anything(), expect.anything())
  })
  it('terminate() mata al huérfano con kill -TERM', async () => {
    const { m, run } = setup()
    await m.holders()
    await m.terminate(200)
    expect(run).toHaveBeenCalledWith('/bin/kill', ['-TERM', '200'], expect.objectContaining({ timeoutMs: expect.any(Number) }))
  })
  it('dispose() mata el propio', () => {
    const { m, handle } = setup()
    m.setOn(true)
    m.dispose()
    expect(handle.kill).toHaveBeenCalled()
    expect(m.isOn()).toBe(false)
  })
  it('terminate() lanza si kill falla, y tras matar saca el pid del listado', async () => {
    const { m, run } = setup()
    await m.holders()
    run.mockImplementation(async (file: string) =>
      file === '/bin/kill' ? { ...ok(), code: 1, stderr: 'no such process' } : file === '/usr/bin/pmset' ? ok(PMSET) : ok(PS)
    )
    await expect(m.terminate(200)).rejects.toThrow(/No se pudo terminar/)
    run.mockImplementation(async (file: string) => (file === '/usr/bin/pmset' ? ok(PMSET) : file === '/bin/ps' ? ok(PS) : ok()))
    await m.terminate(200)
    await expect(m.terminate(200)).rejects.toBeInstanceOf(InvalidInputError)
  })
  it('los programas externos reciben el entorno limpio, no el del proceso', async () => {
    const { m, run } = setup()
    await m.holders()
    await m.terminate(200).catch(() => undefined)
    expect(run.mock.calls.length).toBeGreaterThanOrEqual(2)
    for (const c of run.mock.calls) expect((c as unknown[])[2]).toMatchObject({ env: { PATH: '/x' } })
  })
})
