import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it, vi } from 'vitest'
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
    await reg.pin(HOME)
    expect(await reg.isAllowed(HOME)).toBe(false)
    expect(await reg.isAllowed('/Users/u/Library/x')).toBe(false)
  })

  it('pin permite y unpin vuelve a negar', async () => {
    const { reg } = crear()
    await reg.pin('/Users/u/otra')
    expect(await reg.isAllowed('/Users/u/otra')).toBe(true)
    await reg.unpin('/Users/u/otra')
    expect(await reg.isAllowed('/Users/u/otra')).toBe(false)
  })

  it('pin de una carpeta bajo Library no la permite', async () => {
    const { reg } = crear()
    await reg.pin('/Users/u/Library/Application Support/x')
    expect(await reg.isAllowed('/Users/u/Library/Application Support/x')).toBe(false)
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

describe('RootRegistry con enlaces simbólicos reales', () => {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'termia-roots-')))
  afterAll(() => rmSync(base, { recursive: true, force: true }))

  function crearEn(home: string) {
    return new RootRegistry({
      shellPids: () => new Map(),
      shellCwds: async () => new Map(),
      projectRoot: async () => null,
      home,
    })
  }

  it('un enlace que apunta al home se niega, también si se fija', async () => {
    const home = join(base, 'home')
    mkdirSync(home)
    const enlace = join(base, 'enlace-al-home')
    symlinkSync(home, enlace)
    const reg = crearEn(home)
    await reg.pin(enlace)
    expect(await reg.isAllowed(enlace)).toBe(false)
  })

  it('un enlace que apunta a Library se niega', async () => {
    const home = join(base, 'home2')
    mkdirSync(join(home, 'Library', 'x'), { recursive: true })
    const enlace = join(base, 'enlace-a-library')
    symlinkSync(join(home, 'Library', 'x'), enlace)
    const reg = crearEn(home)
    await reg.pin(enlace)
    expect(await reg.isAllowed(enlace)).toBe(false)
  })

  it('un home que es un enlace también se reconoce como demasiado amplio', async () => {
    const real = join(base, 'home3-real')
    mkdirSync(real)
    const home = join(base, 'home3')
    symlinkSync(real, home)
    const reg = crearEn(home)
    await reg.pin(real)
    expect(await reg.isAllowed(real)).toBe(false)
  })

  it('una carpeta normal fijada se permite, entre el enlace y la ruta real', async () => {
    const home = join(base, 'home4')
    mkdirSync(join(home, 'p'), { recursive: true })
    const enlace = join(base, 'enlace-a-p')
    symlinkSync(join(home, 'p'), enlace)
    const reg = crearEn(home)
    await reg.pin(enlace)
    expect(await reg.isAllowed(enlace)).toBe(true)
    expect(await reg.isAllowed(join(home, 'p'))).toBe(true)
  })
})

describe('lsofCwds', () => {
  const ok = (stdout: string, code = 0): RunResult => ({
    code,
    stdout,
    stderr: '',
    timedOut: false,
    canceled: false,
    error: null,
  })

  it('parsea la salida de lsof -F0pn', async () => {
    const run = vi.fn(async () => ok('p123\0\nfcwd\0n/Users/u/p\0\np456\0\nfcwd\0n/tmp/x y\0\n'))
    const m = await lsofCwds(run, [123, 456])
    expect(m.get(123)).toBe('/Users/u/p')
    expect(m.get(456)).toBe('/tmp/x y')
    expect(run.mock.calls[0]).toEqual(['lsof', ['-a', '-d', 'cwd', '-p', '123,456', '-F0pn'], expect.anything()])
  })

  it('una ruta con un salto de línea no inyecta un pid falso', async () => {
    const run = vi.fn(async () => ok('p123\0\nfcwd\0n/tmp/x\np999\nn/Users/u/falso\0\n'))
    const m = await lsofCwds(run, [123])
    expect([...m.keys()]).toEqual([123])
    expect(m.get(123)).toBe('/tmp/x\np999\nn/Users/u/falso')
  })

  it('una ejecución fallida no devuelve cwds', async () => {
    expect((await lsofCwds(vi.fn(async () => ok('p1\0\nfcwd\0n/tmp\0\n', 1)), [1])).size).toBe(0)
    const conError: RunResult = { ...ok('p1\0\nfcwd\0n/tmp\0\n'), error: 'ENOENT' }
    expect((await lsofCwds(vi.fn(async () => conError), [1])).size).toBe(0)
    const venció: RunResult = { ...ok('p1\0\nfcwd\0n/tmp\0\n'), timedOut: true }
    expect((await lsofCwds(vi.fn(async () => venció), [1])).size).toBe(0)
  })

  it('sin pids no ejecuta nada', async () => {
    const run = vi.fn()
    expect((await lsofCwds(run as never, [])).size).toBe(0)
    expect(run).not.toHaveBeenCalled()
  })
})
