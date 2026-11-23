import { spawn as nodeSpawn, type ChildProcess } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it, vi } from 'vitest'
import { createRequire } from 'node:module'
import { SearchService } from '../../src/main/search/SearchService'
import type { RootRegistry } from '../../src/main/files/RootRegistry'

const base = realpathSync(mkdtempSync(join(tmpdir(), 'termia-search-')))
afterAll(() => rmSync(base, { recursive: true, force: true }))

const rgPath = createRequire(import.meta.url)('@vscode/ripgrep').rgPath as string
const roots = { isAllowed: async () => true } as unknown as RootRegistry
const servicio = new SearchService({ rgPath, roots, home: '/nadie/home' })

const buscar = (root: string, query: string, regex: boolean, caseSensitive = false) =>
  servicio.search(`t-${Math.random()}`, { root, query, regex, caseSensitive })

describe('búsqueda con el ripgrep real', () => {
  it('respeta .gitignore, incluye ocultos y excluye .git', async () => {
    const repo = join(base, 'repo')
    mkdirSync(join(repo, 'dist'), { recursive: true })
    mkdirSync(join(repo, '.git'), { recursive: true })
    writeFileSync(join(repo, '.gitignore'), 'dist/\n')
    writeFileSync(join(repo, 'dist', 'salida.js'), 'aguja\n')
    writeFileSync(join(repo, '.oculto'), 'aguja oculta\n')
    writeFileSync(join(repo, '.git', 'config'), 'aguja en git\n')
    writeFileSync(join(repo, 'visible.ts'), 'una aguja\n')
    // rg solo respeta .gitignore dentro de un repo git: lo marca el directorio .git.
    const r = await buscar(repo, 'aguja', false)
    expect(r.status).toBe('ok')
    if (r.status !== 'ok') return
    expect(r.files.map((f) => f.rel).sort()).toEqual(['.oculto', 'visible.ts'])
    expect(r.total).toBe(2)
  })

  it('una regex mal formada da invalid-regex', async () => {
    const dir = join(base, 'rx')
    mkdirSync(dir)
    writeFileSync(join(dir, 'a.txt'), '(foo\n')
    expect(await buscar(dir, '(foo', true)).toEqual({ status: 'invalid-regex' })
  })

  it('un archivo ilegible dentro de una carpeta «regex» no se toma por una expresión inválida: se entrega lo hallado', async () => {
    const dir = join(base, 'ilegible')
    mkdirSync(join(dir, 'regex'), { recursive: true })
    writeFileSync(join(dir, 'a.txt'), 'hola\n')
    const cerrado = join(dir, 'regex', 'cerrado.txt')
    writeFileSync(cerrado, 'hola\n')
    chmodSync(cerrado, 0o000)
    try {
      // rg sale con código 2 y dice en stderr «rg: ./regex/cerrado.txt: Permission denied».
      for (const regex of [true, false]) {
        const r = await buscar(dir, 'hola', regex)
        expect(r, `regex=${regex}`).toMatchObject({ status: 'ok', total: 1 })
        if (r.status === 'ok') expect(r.files.map((f) => f.rel)).toEqual(['a.txt'])
      }
    } finally {
      chmodSync(cerrado, 0o644)
    }
  })

  it('una expresión que pasa del tamaño máximo de rg da invalid-regex', async () => {
    const dir = join(base, 'enorme')
    mkdirSync(dir)
    writeFileSync(join(dir, 'a.txt'), 'x\n')
    expect(await buscar(dir, 'x{99999}{99999}', true)).toEqual({ status: 'invalid-regex' })
  })

  it('con búsqueda literal «(foo» encuentra el texto', async () => {
    const dir = join(base, 'lit')
    mkdirSync(dir)
    writeFileSync(join(dir, 'a.txt'), 'x (foo y\n')
    const r = await buscar(dir, '(foo', false)
    expect(r).toMatchObject({ status: 'ok', total: 1 })
    if (r.status === 'ok') expect(r.files[0]!.matches[0]!.ranges).toEqual([[2, 6]])
  })

  it('distingue mayúsculas solo con Aa y calcula bien los rangos tras acentos', async () => {
    const dir = join(base, 'caso')
    mkdirSync(dir)
    writeFileSync(join(dir, 'a.txt'), 'ñandú Café\n')
    expect(await buscar(dir, 'café', false, true)).toMatchObject({ status: 'ok', total: 0 })
    const r = await buscar(dir, 'café', false, false)
    expect(r).toMatchObject({ status: 'ok', total: 1 })
    if (r.status === 'ok') expect(r.files[0]!.matches[0]!.ranges).toEqual([[6, 10]])
  })

  it('ignora la configuración de ripgrep del entorno: un --follow ahí no saca la búsqueda de la raíz por un enlace', async () => {
    const dir = join(base, 'conf')
    const fuera = join(base, 'conf-fuera')
    mkdirSync(dir)
    mkdirSync(fuera)
    writeFileSync(join(fuera, 'secreto.txt'), 'aguja de fuera\n')
    writeFileSync(join(dir, 'propio.txt'), 'aguja propia\n')
    symlinkSync(fuera, join(dir, 'enlace'))
    const config = join(base, 'ripgreprc')
    writeFileSync(config, '--follow\n')
    const conConfig = new SearchService({
      rgPath,
      roots,
      home: '/nadie/home',
      env: async () => ({ PATH: process.env.PATH ?? '/usr/bin:/bin', RIPGREP_CONFIG_PATH: config })
    })
    const r = await conConfig.search('conf', { root: dir, query: 'aguja', regex: false, caseSensitive: false })
    expect(r.status).toBe('ok')
    if (r.status === 'ok') expect(r.files.map((f) => f.rel)).toEqual(['propio.txt'])
  })

  it('una letra en archivos minificados enormes: nada de lo que se procesa pasa de 1 MB y el proceso no se bloquea', async () => {
    const dir = join(base, 'minificados')
    mkdirSync(dir)
    // 20 archivos de una sola línea de 1,5 MB, con una «e» cada 8 caracteres.
    const linea = 'var e=1;'.repeat(190_000)
    for (let i = 0; i < 20; i++) writeFileSync(join(dir, `v${i}.min.js`), linea + '\n')
    const parse = vi.spyOn(JSON, 'parse')
    let maxLag = 0
    let last = performance.now()
    const tick = setInterval(() => {
      const now = performance.now()
      maxLag = Math.max(maxLag, now - last)
      last = now
    }, 5)
    try {
      const r = await buscar(dir, 'e', false)
      // Cada línea pasa de 1 MB de JSON: todas se descartan, solo se recorren y se cuentan.
      expect(r).toMatchObject({ status: 'ok', total: 0, truncated: false, skipped: 20 })
      const mayor = parse.mock.calls.reduce((n, [s]) => Math.max(n, typeof s === 'string' ? s.length : 0), 0)
      expect(mayor).toBeLessThanOrEqual(1024 * 1024)
      expect(maxLag).toBeLessThan(500)
    } finally {
      clearInterval(tick)
      parse.mockRestore()
    }
  })

  it('un texto que parece opción se busca como texto', async () => {
    const dir = join(base, 'opt')
    mkdirSync(dir)
    writeFileSync(join(dir, 'a.txt'), 'usa -rf aquí\n')
    expect(await buscar(dir, '-rf', false)).toMatchObject({ status: 'ok', total: 1 })
  })

  it('un archivo de más de 2 MB no aparece (--max-filesize)', async () => {
    const dir = join(base, 'tam')
    mkdirSync(dir)
    writeFileSync(join(dir, 'chico.txt'), 'aguja\n')
    writeFileSync(join(dir, 'grande.txt'), 'aguja\n' + 'relleno\n'.repeat(300_000)) // unos 2,4 MB
    const r = await buscar(dir, 'aguja', false)
    expect(r.status).toBe('ok')
    if (r.status === 'ok') expect(r.files.map((f) => f.rel)).toEqual(['chico.txt'])
  })

  it('un archivo binario (con un byte nulo) no aparece', async () => {
    const dir = join(base, 'bin')
    mkdirSync(dir)
    writeFileSync(join(dir, 'texto.txt'), 'aguja\n')
    writeFileSync(join(dir, 'datos.bin'), Buffer.concat([Buffer.from('aguja\n'), Buffer.from([0]), Buffer.from('mas\n')]))
    const r = await buscar(dir, 'aguja', false)
    expect(r.status).toBe('ok')
    if (r.status === 'ok') expect(r.files.map((f) => f.rel)).toEqual(['texto.txt'])
  })

  it('cancelar mata el proceso rg de verdad: no queda ninguno huérfano', async () => {
    const dir = join(base, 'cancel')
    mkdirSync(dir)
    // Mucha salida (unos 3 MB) pero menos de 2000 coincidencias, para que el tope no lo detenga:
    // con la lectura en pausa, rg llena la tubería y se queda bloqueado escribiendo.
    const linea = 'aguja ' + 'x'.repeat(1500) + '\n'
    writeFileSync(join(dir, 'a.txt'), linea.repeat(1000))
    writeFileSync(join(dir, 'b.txt'), linea.repeat(900))
    let hijo: ChildProcess | null = null
    const espiado = ((...args: Parameters<typeof nodeSpawn>) => {
      const h = nodeSpawn(...args)
      hijo = h
      // Con el servicio ya leyendo (sus oyentes se ponen justo después de este retorno), se pausa:
      // rg queda vivo, bloqueado al escribir.
      queueMicrotask(() => h.stdout?.pause())
      return h
    }) as typeof nodeSpawn
    const s = new SearchService({ rgPath, roots, home: '/nadie/home', spawn: espiado })
    const p = s.search('c1', { root: dir, query: 'aguja', regex: false, caseSensitive: false })
    await vi.waitFor(() => expect(hijo).not.toBeNull())
    const proc = hijo as unknown as ChildProcess
    const pid = proc.pid!
    await new Promise((r) => setTimeout(r, 300))
    const vivo = (): boolean => {
      try {
        process.kill(pid, 0)
        return true
      } catch {
        return false
      }
    }
    expect(vivo()).toBe(true)
    s.cancel('c1')
    expect(await p).toEqual({ status: 'canceled' })
    await vi.waitFor(() => expect(vivo()).toBe(false), { timeout: 3000 })
  })
})
