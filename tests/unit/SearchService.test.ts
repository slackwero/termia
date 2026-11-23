import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SearchService } from '../../src/main/search/SearchService'
import type { RootRegistry } from '../../src/main/files/RootRegistry'

class FakeChild extends EventEmitter {
  stdout = new PassThrough()
  stderr = new PassThrough()
  killed = false
  kill = vi.fn(() => {
    this.killed = true
    return true
  })
  end(code: number | null): void {
    this.stdout.end()
    this.stderr.end()
    setImmediate(() => this.emit('close', code, null))
  }
}

const HOME = '/Users/u'
const req = { root: '/Users/u/proyectos/app', query: 'hola', caseSensitive: false, regex: false }

function crear(o: { allowed?: boolean; rgPath?: string | null; timeoutMs?: number; allowedAfterMs?: number; envAfterMs?: number } = {}) {
  const hijo = new FakeChild()
  const spawn = vi.fn(() => hijo)
  const espera = (ms: number | undefined): Promise<void> => (ms ? new Promise((r) => setTimeout(r, ms)) : Promise.resolve())
  const roots = {
    isAllowed: vi.fn(async () => {
      await espera(o.allowedAfterMs)
      return o.allowed ?? true
    })
  } as unknown as RootRegistry
  const servicio = new SearchService({
    rgPath: o.rgPath === undefined ? '/rg' : o.rgPath,
    roots,
    home: HOME,
    spawn: spawn as never,
    timeoutMs: o.timeoutMs,
    ...(o.envAfterMs ? { env: async () => (await espera(o.envAfterMs), {}) } : {})
  })
  return { servicio, hijo, spawn }
}

// Una línea `--json` de coincidencia, como la imprime rg.
const lineaJson = (path: string, text: string, subs: Array<[number, number]>): string =>
  JSON.stringify({
    type: 'match',
    data: {
      path: { text: path },
      lines: { text },
      line_number: 1,
      submatches: subs.map(([start, end]) => ({ match: { text: text.slice(start, end) }, start, end }))
    }
  }) + '\n'

const esperarSpawn = async (spawn: ReturnType<typeof vi.fn>): Promise<void> => {
  await vi.waitFor(() => expect(spawn).toHaveBeenCalled())
}

describe('SearchService', () => {
  it('lanza rg en la raíz, sin shell, con los argumentos de rgArgs', async () => {
    const { servicio, hijo, spawn } = crear()
    const p = servicio.search('1', req)
    await esperarSpawn(spawn)
    const [file, args, opts] = spawn.mock.calls[0] as unknown as [string, string[], { cwd: string; shell?: boolean }]
    expect(file).toBe('/rg')
    expect(args).toContain('--json')
    expect(opts.cwd).toBe(req.root)
    expect(opts.shell).toBeFalsy()
    hijo.end(1)
    expect(await p).toEqual({ status: 'ok', files: [], total: 0, truncated: false })
  })

  it('lee las coincidencias que rg imprime por stdout', async () => {
    const { servicio, hijo, spawn } = crear()
    const p = servicio.search('1', req)
    await esperarSpawn(spawn)
    hijo.stdout.write(
      JSON.stringify({
        type: 'match',
        data: { path: { text: './a.txt' }, lines: { text: 'hola\n' }, line_number: 1, submatches: [{ match: { text: 'hola' }, start: 0, end: 4 }] }
      }) + '\n'
    )
    hijo.end(0)
    const r = await p
    expect(r).toMatchObject({ status: 'ok', total: 1, truncated: false })
  })

  it('un código 2 con «regex parse error» da invalid-regex', async () => {
    const { servicio, hijo, spawn } = crear()
    const p = servicio.search('1', { ...req, regex: true, query: '(foo' })
    await esperarSpawn(spawn)
    hijo.stderr.write('rg: regex parse error:\n    (?:(foo)\n       ^\nerror: unclosed group\n')
    hijo.end(2)
    expect(await p).toEqual({ status: 'invalid-regex' })
  })

  it('el error de rg por un \\n en modo regex (otra variante de «regex») da invalid-regex', async () => {
    const { servicio, hijo, spawn } = crear()
    const p = servicio.search('1', { ...req, regex: true, query: 'a\\nb' })
    await esperarSpawn(spawn)
    hijo.stderr.write('rg: the literal "\\n" is not allowed in a regex\n\nConsider enabling multiline mode with the --multiline flag (or -U for short).\n')
    hijo.end(2)
    expect(await p).toEqual({ status: 'invalid-regex' })
  })

  it('el error de rg por pasar el tamaño máximo de la expresión da invalid-regex', async () => {
    const { servicio, hijo, spawn } = crear()
    const p = servicio.search('1', { ...req, regex: true, query: 'x{99999}{99999}' })
    await esperarSpawn(spawn)
    hijo.stderr.write('rg: compiled regex exceeds size limit of 104857600\n')
    hijo.end(2)
    expect(await p).toEqual({ status: 'invalid-regex' })
  })

  it('con .* encendido, un archivo ilegible dentro de una carpeta «regex» no se toma por una expresión inválida', async () => {
    const { servicio, hijo, spawn } = crear()
    const p = servicio.search('1', { ...req, regex: true })
    await esperarSpawn(spawn)
    hijo.stdout.write(lineaJson('./a.txt', 'hola\n', [[0, 4]]))
    hijo.stderr.write('rg: ./regex/cerrado.txt: Permission denied (os error 13)\n')
    hijo.end(2)
    expect(await p).toMatchObject({ status: 'ok', total: 1 })
  })

  it('una ruta con las palabras de un error de rg sigue siendo el error de un archivo, no de la expresión', async () => {
    for (const ruta of ['./regex parse error.txt', './error parsing regex/a.txt', './not allowed in a regex.md', './size limit/b.txt']) {
      const { servicio, hijo, spawn } = crear()
      const p = servicio.search('1', { ...req, regex: true })
      await esperarSpawn(spawn)
      hijo.stdout.write(lineaJson('./a.txt', 'hola\n', [[0, 4]]))
      hijo.stderr.write(`rg: ${ruta}: Permission denied (os error 13)\n`)
      hijo.end(2)
      expect(await p, ruta).toMatchObject({ status: 'ok', total: 1 })
    }
  })

  it('con .* apagado nunca da invalid-regex: la búsqueda es literal', async () => {
    const { servicio, hijo, spawn } = crear()
    const p = servicio.search('1', req)
    await esperarSpawn(spawn)
    hijo.stdout.write(lineaJson('./a.txt', 'hola\n', [[0, 4]]))
    hijo.stderr.write('rg: ./regex/cerrado.txt: Permission denied (os error 13)\n')
    hijo.end(2)
    expect(await p).toMatchObject({ status: 'ok', total: 1 })

    const otra = crear()
    const q = otra.servicio.search('2', req)
    await esperarSpawn(otra.spawn)
    otra.hijo.stderr.write('rg: regex parse error:\n    (?:x)\nerror: algo\n')
    otra.hijo.end(2)
    expect(await q).toEqual({ status: 'failed' })
  })

  it('un close con código null (señal externa) da failed, no ok vacío', async () => {
    const { servicio, hijo, spawn } = crear()
    const p = servicio.search('1', req)
    await esperarSpawn(spawn)
    hijo.end(null)
    expect(await p).toEqual({ status: 'failed' })
  })

  it('un código 2 sin error de regex y sin nada hallado da failed', async () => {
    const { servicio, hijo, spawn } = crear()
    const p = servicio.search('1', req)
    await esperarSpawn(spawn)
    hijo.stderr.write('rg: unrecognized flag --nada\n')
    hijo.end(2)
    expect(await p).toEqual({ status: 'failed' })
  })

  it('un código 2 por un archivo ilegible no descarta lo hallado', async () => {
    const { servicio, hijo, spawn } = crear()
    const p = servicio.search('1', req)
    await esperarSpawn(spawn)
    hijo.stdout.write(lineaJson('./a.txt', 'hola\n', [[0, 4]]))
    hijo.stderr.write('rg: ./b.txt: Permission denied (os error 13)\n')
    hijo.end(2)
    expect(await p).toMatchObject({ status: 'ok', total: 1 })
  })

  it('pasado timeoutMs mata el proceso y da timeout', async () => {
    const { servicio, hijo, spawn } = crear({ timeoutMs: 20 })
    const r = await servicio.search('1', req)
    expect(r).toEqual({ status: 'timeout' })
    expect(spawn).toHaveBeenCalled()
    expect(hijo.kill).toHaveBeenCalled()
  })

  it('cancel mata el proceso y da canceled', async () => {
    const { servicio, hijo, spawn } = crear()
    const p = servicio.search('7', req)
    await esperarSpawn(spawn)
    servicio.cancel('7')
    expect(await p).toEqual({ status: 'canceled' })
    expect(hijo.kill).toHaveBeenCalled()
  })

  it('cancelAll cancela todas las búsquedas en curso', async () => {
    const { servicio, hijo, spawn } = crear()
    const p = servicio.search('7', req)
    await esperarSpawn(spawn)
    servicio.cancelAll()
    expect(await p).toEqual({ status: 'canceled' })
    expect(hijo.kill).toHaveBeenCalled()
  })

  it('cancelar un id que no existe no hace nada', () => {
    const { servicio } = crear()
    expect(() => servicio.cancel('nada')).not.toThrow()
  })

  it('al pasar MAX_MATCHES mata el proceso y marca truncated', async () => {
    const { servicio, hijo, spawn } = crear()
    const p = servicio.search('1', req)
    await esperarSpawn(spawn)
    const una = JSON.stringify({
      type: 'match',
      data: { path: { text: './a.txt' }, lines: { text: 'x\n' }, line_number: 1, submatches: [{ match: { text: 'x' }, start: 0, end: 1 }] }
    })
    hijo.stdout.write((una + '\n').repeat(2001))
    const r = await p
    expect(r).toMatchObject({ status: 'ok', truncated: true })
    // Se leyó una más que el tope: es lo que dice que hay más.
    if (r.status === 'ok') {
      expect(r.total).toBeGreaterThanOrEqual(2001)
      expect(r.files[0]!.matches.reduce((n, m) => n + m.hits, 0)).toBe(2000)
    }
    expect(hijo.kill).toHaveBeenCalled()
  })

  it('el tope cuenta coincidencias: 1001 líneas con dos cada una ya lo pasan y se detiene rg', async () => {
    const { servicio, hijo, spawn } = crear()
    const p = servicio.search('1', req)
    await esperarSpawn(spawn)
    const dos = JSON.stringify({
      type: 'match',
      data: {
        path: { text: './a.txt' },
        lines: { text: 'x x\n' },
        line_number: 1,
        submatches: [{ match: { text: 'x' }, start: 0, end: 1 }, { match: { text: 'x' }, start: 2, end: 3 }]
      }
    })
    hijo.stdout.write((dos + '\n').repeat(1001))
    await vi.waitFor(() => expect(hijo.kill).toHaveBeenCalled())
    const r = await p
    expect(r).toMatchObject({ status: 'ok', truncated: true })
    if (r.status === 'ok') expect(r.files[0]!.matches.reduce((n, m) => n + m.hits, 0)).toBe(2000)
  })

  it('una línea de más de 1 MB se descarta sin juntarla ni procesarla, se cuenta y las demás se leen', async () => {
    const parse = vi.spyOn(JSON, 'parse')
    try {
      const { servicio, hijo, spawn } = crear()
      const p = servicio.search('1', req)
      await esperarSpawn(spawn)
      // Una línea minificada de 5 MB, en trozos de 64 KB como los entrega rg.
      const enorme = lineaJson('./min.js', 'e'.repeat(5 * 1024 * 1024) + '\n', [[0, 1]])
      for (let i = 0; i < enorme.length; i += 65_536) hijo.stdout.write(enorme.slice(i, i + 65_536))
      hijo.stdout.write(lineaJson('./a.txt', 'hola\n', [[0, 4]]))
      hijo.end(0)
      const r = await p
      expect(r).toMatchObject({ status: 'ok', total: 1, truncated: false, skipped: 1 })
      if (r.status === 'ok') expect(r.files.map((f) => f.rel)).toEqual(['a.txt'])
      const mayor = parse.mock.calls.reduce((n, [s]) => Math.max(n, typeof s === 'string' ? s.length : 0), 0)
      expect(mayor).toBeLessThanOrEqual(1024 * 1024)
    } finally {
      parse.mockRestore()
    }
  })

  it('una línea de 40 KB con una búsqueda de una letra no se descarta aunque su JSON pase de 256 KB', async () => {
    const { servicio, hijo, spawn } = crear()
    const p = servicio.search('1', req)
    await esperarSpawn(spawn)
    // 40 KB con una «e» cada 4 caracteres: 10 000 coincidencias, unos 500 KB de JSON.
    const texto = 'exyz'.repeat(10_000)
    const subs: Array<[number, number]> = []
    for (let i = 0; i < texto.length; i += 4) subs.push([i, i + 1])
    const json = lineaJson('./a.txt', texto + '\n', subs)
    expect(json.length).toBeGreaterThan(256 * 1024)
    hijo.stdout.write(json)
    hijo.end(0)
    const r = await p
    expect(r).toMatchObject({ status: 'ok', truncated: true })
    if (r.status === 'ok') {
      expect(r.skipped).toBeUndefined()
      expect(r.files.map((f) => f.rel)).toEqual(['a.txt'])
    }
  })

  it('el tope de 32 MB cuenta solo lo retenido: las líneas descartadas solo se recorren', async () => {
    const { servicio, hijo, spawn } = crear()
    const p = servicio.search('1', req)
    await esperarSpawn(spawn)
    // 20 líneas minificadas de 2,5 MB (50 MB en total, más que el tope) y después código propio.
    const enorme = lineaJson('./vendor.min.js', 'e'.repeat(2_500_000) + '\n', [[0, 1]])
    for (let i = 0; i < 20; i++) hijo.stdout.write(enorme)
    hijo.stdout.write(lineaJson('./propio.ts', 'hola\n', [[0, 4]]))
    hijo.end(0)
    const r = await p
    expect(r).toMatchObject({ status: 'ok', total: 1, truncated: false, skipped: 20 })
    if (r.status === 'ok') expect(r.files.map((f) => f.rel)).toEqual(['propio.ts'])
    expect(hijo.kill).not.toHaveBeenCalled()
  })

  it('pasados 32 MB de salida se detiene rg y se entrega lo leído como truncado', async () => {
    const { servicio, hijo, spawn } = crear()
    const p = servicio.search('1', req)
    await esperarSpawn(spawn)
    // Líneas de 100 KB con una coincidencia cada una: 340 son unos 34 MB y apenas 340 coincidencias.
    const linea = lineaJson('./grande.txt', 'x'.repeat(100 * 1024) + '\n', [[0, 1]])
    for (let i = 0; i < 340; i++) hijo.stdout.write(linea)
    await vi.waitFor(() => expect(hijo.kill).toHaveBeenCalled())
    const r = await p
    expect(r).toMatchObject({ status: 'ok', truncated: true })
    // Lo cortó el tamaño de la salida, no el tope de coincidencias.
    if (r.status === 'ok') expect(r.total).toBeLessThan(2000)
  })

  it('con rgPath null da no-rg sin lanzar nada', async () => {
    const { servicio, spawn } = crear({ rgPath: null })
    expect(await servicio.search('1', req)).toEqual({ status: 'no-rg' })
    expect(spawn).not.toHaveBeenCalled()
  })

  it('si el binario no se puede ejecutar da no-rg', async () => {
    const { servicio, hijo, spawn } = crear()
    const p = servicio.search('1', req)
    await esperarSpawn(spawn)
    hijo.emit('error', Object.assign(new Error('spawn ENOENT'), { code: 'ENOENT' }))
    expect(await p).toEqual({ status: 'no-rg' })
  })

  it('una raíz no permitida da not-allowed sin lanzar nada', async () => {
    const { servicio, spawn } = crear({ allowed: false })
    expect(await servicio.search('1', req)).toEqual({ status: 'not-allowed' })
    expect(spawn).not.toHaveBeenCalled()
  })

  it('una raíz demasiado amplia da too-broad sin lanzar nada', async () => {
    const { servicio, spawn } = crear()
    expect(await servicio.search('1', { ...req, root: HOME })).toEqual({ status: 'too-broad' })
    expect(await servicio.search('2', { ...req, root: '/' })).toEqual({ status: 'too-broad' })
    expect(spawn).not.toHaveBeenCalled()
  })

  it('cancelar mientras se comprueba la raíz evita lanzar rg', async () => {
    const { servicio, spawn } = crear()
    const p = servicio.search('1', req)
    servicio.cancel('1')
    expect(await p).toEqual({ status: 'canceled' })
    expect(spawn).not.toHaveBeenCalled()
  })

  describe('tiempo máximo por omisión', () => {
    afterEach(() => vi.useRealTimers())

    it('corta a los 20 s: a los 19 999 ms sigue y a los 20 000 ms da timeout', async () => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      const { servicio, hijo, spawn } = crear()
      const p = servicio.search('1', req)
      // vi.waitFor adelanta los temporizadores falsos: se vacían las promesas sin avanzar el reloj.
      await vi.advanceTimersByTimeAsync(0)
      expect(spawn).toHaveBeenCalled()
      let resultado: unknown = null
      void p.then((r) => (resultado = r))
      await vi.advanceTimersByTimeAsync(19_999)
      expect(resultado).toBeNull()
      await vi.advanceTimersByTimeAsync(1)
      expect(resultado).toEqual({ status: 'timeout' })
      expect(hijo.kill).toHaveBeenCalled()
    })

    it('los 20 s cuentan desde el inicio de search(): isAllowed y env() lentos gastan del mismo plazo', async () => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      // 12 s comprobando la raíz + 6 s esperando el entorno = 18 s antes de lanzar rg.
      const { servicio, hijo, spawn } = crear({ allowedAfterMs: 12_000, envAfterMs: 6_000 })
      const p = servicio.search('1', req)
      let resultado: unknown = null
      void p.then((r) => (resultado = r))
      await vi.advanceTimersByTimeAsync(18_000)
      expect(spawn).toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(1_999)
      expect(resultado).toBeNull()
      await vi.advanceTimersByTimeAsync(1)
      expect(resultado).toEqual({ status: 'timeout' })
      expect(hijo.kill).toHaveBeenCalled()
    })

    it('si el plazo vence antes de lanzar rg, da timeout y no lanza nada', async () => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      const { servicio, spawn } = crear({ allowedAfterMs: 25_000 })
      const p = servicio.search('1', req)
      let resultado: unknown = null
      void p.then((r) => (resultado = r))
      await vi.advanceTimersByTimeAsync(20_000)
      expect(resultado).toEqual({ status: 'timeout' })
      await vi.advanceTimersByTimeAsync(10_000)
      expect(spawn).not.toHaveBeenCalled()
    })
  })
})
