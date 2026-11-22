import { describe, expect, it, vi } from 'vitest'
import { RootRegistry, lsofCwds } from '../../src/main/files/RootRegistry'
import type { RunResult } from '../../src/main/exec/run'

const HOME = '/Users/u'

function crear(cwd = '/Users/u/proyectos/app', now = () => 0) {
  const shellCwds = vi.fn(async (pids: number[]) => new Map(pids.map((p) => [p, cwd])))
  const reg = new RootRegistry({
    shellPids: () => new Map([['c1', 100]]),
    shellCwds,
    projectRoot: async (c) => (c.startsWith('/Users/u/proyectos/app') ? '/Users/u/proyectos/app' : null),
    home: HOME,
    now,
  })
  return { reg, shellCwds }
}

describe('RootRegistry', () => {
  it('permite el cwd de una shell viva y su raíz de proyecto', async () => {
    const { reg } = crear('/Users/u/proyectos/app/src')
    expect(await reg.isAllowed('/Users/u/proyectos/app/src')).toBe(true)
    expect(await reg.isAllowed('/Users/u/proyectos/app')).toBe(true)
  })

  it('niega una carpeta cualquiera', async () => {
    const { reg } = crear()
    expect(await reg.isAllowed('/Users/u/otra')).toBe(false)
  })

  it('isTooBroad gana siempre, aunque una shell esté en el home', async () => {
    const { reg } = crear(HOME)
    expect(await reg.isAllowed(HOME)).toBe(false)
    reg.pin(HOME)
    expect(await reg.isAllowed(HOME)).toBe(false)
    expect(await reg.isAllowed('/Users/u/Library/x')).toBe(false)
  })

  it('pin permite y unpin vuelve a negar', async () => {
    const { reg } = crear()
    reg.pin('/Users/u/otra')
    expect(await reg.isAllowed('/Users/u/otra')).toBe(true)
    reg.unpin('/Users/u/otra')
    expect(await reg.isAllowed('/Users/u/otra')).toBe(false)
  })

  it('cachea 2 s el resultado de shellCwds', async () => {
    let t = 0
    const { reg, shellCwds } = crear('/Users/u/proyectos/app', () => t)
    await reg.isAllowed('/Users/u/proyectos/app')
    await reg.isAllowed('/Users/u/proyectos/app')
    expect(shellCwds).toHaveBeenCalledTimes(1)
    t = 2500
    await reg.isAllowed('/Users/u/proyectos/app')
    expect(shellCwds).toHaveBeenCalledTimes(2)
  })
})

describe('lsofCwds', () => {
  it('parsea la salida de lsof -Fpn', async () => {
    const run = vi.fn(
      async (): Promise<RunResult> => ({
        code: 0,
        stdout: 'p123\nfcwd\nn/Users/u/p\np456\nfcwd\nn/tmp/x y\n',
        stderr: '',
        timedOut: false,
        canceled: false,
        error: null,
      }),
    )
    const m = await lsofCwds(run, [123, 456])
    expect(m.get(123)).toBe('/Users/u/p')
    expect(m.get(456)).toBe('/tmp/x y')
    expect(run.mock.calls[0]).toEqual(['lsof', ['-a', '-d', 'cwd', '-p', '123,456', '-Fpn'], expect.anything()])
  })

  it('sin pids no ejecuta nada', async () => {
    const run = vi.fn()
    expect((await lsofCwds(run as never, [])).size).toBe(0)
    expect(run).not.toHaveBeenCalled()
  })
})
