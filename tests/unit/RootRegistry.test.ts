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

  it('niega una subcarpeta del cwd: se permite la carpeta de la shell, no lo que cuelga de ella', async () => {
    const { reg } = crear('/Users/u/proyectos/app')
    expect(await reg.isAllowed('/Users/u/proyectos/app')).toBe(true)
    expect(await reg.isAllowed('/Users/u/proyectos/app/src')).toBe(false)
    expect(await reg.isAllowed('/Users/u/proyectos/app/src/lib')).toBe(false)
  })

  it('isTooBroad gana siempre, aunque una shell esté en el home', async () => {
    const { reg } = crear(HOME)
    expect(await reg.isAllowed(HOME)).toBe(false)
    await reg.pin(HOME)
    expect(await reg.isAllowed(HOME)).toBe(false)
    expect(await reg.isAllowed('/Users/u/Library/x')).toBe(false)
  })

  it('pin permite y unpin con su clave vuelve a negar', async () => {
    const { reg } = crear()
    const key = await reg.pin('/Users/u/otra')
    expect(await reg.isAllowed('/Users/u/otra')).toBe(true)
    reg.unpin(key)
    expect(await reg.isAllowed('/Users/u/otra')).toBe(false)
  })

  it('pin de una carpeta bajo Library no la permite', async () => {
    const { reg } = crear()
    await reg.pin('/Users/u/Library/Application Support/x')
    expect(await reg.isAllowed('/Users/u/Library/Application Support/x')).toBe(false)
    // Ni Library misma.
    await reg.pin('/Users/u/Library')
    expect(await reg.isAllowed('/Users/u/Library')).toBe(false)
  })

  it('una consulta fallida de cwds no se guarda en caché', async () => {
    const shellCwds = vi.fn().mockRejectedValueOnce(new Error('lsof falló')).mockResolvedValue(new Map([[100, '/Users/u/proyectos/app']]))
    const reg = new RootRegistry({
      shellPids: () => new Map([['c1', 100]]),
      shellCwds,
      projectRoot: async () => null,
      home: HOME,
      now: () => 0,
    })
    expect(await reg.isAllowed('/Users/u/proyectos/app')).toBe(false)
    expect(await reg.isAllowed('/Users/u/proyectos/app')).toBe(true)
    expect(shellCwds).toHaveBeenCalledTimes(2)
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

  // Una consola que se abre o hace cd a otra carpeta: shellCwds cambia de respuesta.
  function crearMovil(now: () => number) {
    let cwd = '/Users/u/proyectos/app'
    const shellCwds = vi.fn(async (pids: number[]) => new Map(pids.map((p) => [p, cwd])))
    const reg = new RootRegistry({
      shellPids: () => new Map([['c1', 100]]),
      shellCwds,
      projectRoot: async () => null,
      home: HOME,
      now
    })
    return { reg, shellCwds, irA: (c: string) => (cwd = c) }
  }

  it('una raíz que falta en lo calculado hace recalcular si eso tiene más de 250 ms: una consola nueva no espera 2 s', async () => {
    let t = 0
    const { reg, shellCwds, irA } = crearMovil(() => t)
    expect(await reg.isAllowed('/Users/u/proyectos/app')).toBe(true)
    irA('/Users/u/proyectos/otro')
    // Recién calculado: una raíz que falta no vuelve a lanzar lsof.
    t = 100
    expect(await reg.isAllowed('/Users/u/proyectos/otro')).toBe(false)
    expect(shellCwds).toHaveBeenCalledTimes(1)
    // Pasados 250 ms, sí: y la raíz nueva se permite enseguida.
    t = 300
    expect(await reg.isAllowed('/Users/u/proyectos/otro')).toBe(true)
    expect(shellCwds).toHaveBeenCalledTimes(2)
    // Lo recalculado vuelve a servir para las siguientes.
    t = 400
    expect(await reg.isAllowed('/Users/u/proyectos/otro')).toBe(true)
    expect(shellCwds).toHaveBeenCalledTimes(2)
  })

  it('la negativa no se guarda: una raíz negada se vuelve a consultar, a lo sumo una vez cada 250 ms', async () => {
    let t = 0
    const { reg, shellCwds } = crearMovil(() => t)
    await reg.isAllowed('/Users/u/proyectos/app')
    t = 300
    expect(await reg.isAllowed('/Users/u/nada')).toBe(false)
    expect(shellCwds).toHaveBeenCalledTimes(2)
    t = 400
    expect(await reg.isAllowed('/Users/u/nada')).toBe(false)
    expect(shellCwds).toHaveBeenCalledTimes(2)
    t = 600
    expect(await reg.isAllowed('/Users/u/nada')).toBe(false)
    expect(shellCwds).toHaveBeenCalledTimes(3)
  })

  it('si lsof falla al recalcular, la consulta siguiente lo vuelve a intentar y la raíz se permite', async () => {
    let t = 0
    const { reg, shellCwds, irA } = crearMovil(() => t)
    await reg.isAllowed('/Users/u/proyectos/app')
    irA('/Users/u/proyectos/otro')
    shellCwds.mockRejectedValueOnce(new Error('lsof falló'))
    t = 300
    expect(await reg.isAllowed('/Users/u/proyectos/otro')).toBe(false)
    t = 310
    expect(await reg.isAllowed('/Users/u/proyectos/otro')).toBe(true)
    expect(shellCwds).toHaveBeenCalledTimes(3)
  })

  it('varias consultas a la vez comparten un solo lsof, al principio y al recalcular por una raíz que falta', async () => {
    let t = 0
    const { reg, shellCwds, irA } = crearMovil(() => t)
    let soltar: () => void = () => {}
    const lento = (cwd: string) => async (pids: number[]) => {
      await new Promise<void>((r) => (soltar = r))
      return new Map(pids.map((p) => [p, cwd]))
    }
    shellCwds.mockImplementationOnce(lento('/Users/u/proyectos/app'))
    const primeras = Array.from({ length: 5 }, () => reg.isAllowed('/Users/u/proyectos/app'))
    await vi.waitFor(() => expect(shellCwds).toHaveBeenCalledTimes(1))
    soltar()
    expect(await Promise.all(primeras)).toEqual([true, true, true, true, true])
    expect(shellCwds).toHaveBeenCalledTimes(1)

    irA('/Users/u/proyectos/otro')
    shellCwds.mockImplementationOnce(lento('/Users/u/proyectos/otro'))
    t = 300
    const otras = Array.from({ length: 5 }, () => reg.isAllowed('/Users/u/proyectos/otro'))
    await vi.waitFor(() => expect(shellCwds).toHaveBeenCalledTimes(2))
    soltar()
    expect(await Promise.all(otras)).toEqual([true, true, true, true, true])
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

  it('pin devuelve la ruta canónica, y unpin suelta esa clave aunque el enlace ya no exista', async () => {
    const home = join(base, 'home5')
    mkdirSync(join(home, 'p'), { recursive: true })
    const enlace = join(base, 'enlace-a-p5')
    symlinkSync(join(home, 'p'), enlace)
    const reg = crearEn(home)
    const key = await reg.pin(enlace)
    expect(key).toBe(join(home, 'p'))
    rmSync(enlace)
    reg.unpin(key)
    expect(await reg.isAllowed(join(home, 'p'))).toBe(false)
  })

  it('en APFS, una raíz pedida con otras mayúsculas se resuelve a la misma', async () => {
    const home = join(base, 'home6')
    mkdirSync(join(home, 'Proj'), { recursive: true })
    const reg = crearEn(home)
    expect(await reg.pin(join(home, 'PROJ'))).toBe(join(home, 'Proj'))
    expect(await reg.isAllowed(join(home, 'proj'))).toBe(true)
    expect(await reg.isAllowed(join(home, 'Proj'))).toBe(true)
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
    expect(run.mock.calls[0]).toEqual(['/usr/sbin/lsof', ['-a', '-d', 'cwd', '-p', '123,456', '-F0pn'], expect.anything()])
  })

  it('una ruta con un salto de línea no inyecta un pid falso', async () => {
    const run = vi.fn(async () => ok('p123\0\nfcwd\0n/tmp/x\np999\nn/Users/u/falso\0\n'))
    const m = await lsofCwds(run, [123])
    expect([...m.keys()]).toEqual([123])
    expect(m.get(123)).toBe('/tmp/x\np999\nn/Users/u/falso')
  })

  it('un pid que no es un entero de solo dígitos se ignora, con su cwd', async () => {
    // Number() aceptaría todos estos como 100: ninguno debe pasar por el pid pedido.
    const raros = ['p100.0', 'p1e2', 'p 100', 'p0x64', 'p+100', 'p']
    const salida = raros.map((p) => `${p}\0\nfcwd\0n/ajeno\0\n`).join('') + 'p7\0\nfcwd\0n/tmp/bueno\0\n'
    const run = vi.fn(async () => ok(salida))
    const m = await lsofCwds(run, [100, 7])
    expect([...m.entries()]).toEqual([[7, '/tmp/bueno']])
  })

  it('código 1 con salida parcial devuelve los pids vivos y solo los pedidos', async () => {
    const run = vi.fn(async () => ok('p1\0\nfcwd\0n/tmp/a\0\np77\0\nfcwd\0n/ajeno\0\n', 1))
    const m = await lsofCwds(run, [1, 999999])
    expect([...m.entries()]).toEqual([[1, '/tmp/a']])
  })

  it('un error, un tiempo agotado o una cancelación se tratan como fallo', async () => {
    const base = ok('p1\0\nfcwd\0n/tmp\0\n')
    await expect(lsofCwds(vi.fn(async () => ({ ...base, error: 'ENOENT' })), [1])).rejects.toThrow()
    await expect(lsofCwds(vi.fn(async () => ({ ...base, timedOut: true })), [1])).rejects.toThrow()
    await expect(lsofCwds(vi.fn(async () => ({ ...base, canceled: true })), [1])).rejects.toThrow()
  })

  it('lsof se ejecuta por ruta absoluta y con LC_ALL UTF-8', async () => {
    const run = vi.fn(async () => ok(''))
    await lsofCwds(run, [1])
    const [file, , opts] = run.mock.calls[0] as unknown as [string, string[], { env: Record<string, string> }]
    expect(file).toBe('/usr/sbin/lsof')
    expect(opts.env.LC_ALL).toBe('en_US.UTF-8')
  })

  it('sin pids no ejecuta nada', async () => {
    const run = vi.fn()
    expect((await lsofCwds(run as never, [])).size).toBe(0)
    expect(run).not.toHaveBeenCalled()
  })
})
