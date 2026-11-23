import { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { FileService, gitIgnoredNames, hashOf } from '../../src/main/files/FileService'
import type { RootRegistry } from '../../src/main/files/RootRegistry'
import { MAX_EDIT_BYTES } from '../../src/shared/files'

const base = realpathSync(mkdtempSync(join(tmpdir(), 'termia-fs-')))
afterAll(() => rmSync(base, { recursive: true, force: true }))

let n = 0
let root = ''
let permitido = true
let ignorados = new Set<string>()
const roots = { isAllowed: async () => permitido } as unknown as RootRegistry
const svc = new FileService({ roots, gitIgnored: async () => ignorados })

beforeEach(() => {
  root = join(base, `p${n++}`)
  mkdirSync(root)
  permitido = true
  ignorados = new Set()
})

describe('list', () => {
  it('marca los ignorados según git', async () => {
    writeFileSync(join(root, 'a.txt'), 'x')
    writeFileSync(join(root, 'b.log'), 'x')
    mkdirSync(join(root, 'sub'))
    ignorados = new Set(['b.log'])
    const r = await svc.list(root, '')
    expect(r.status).toBe('ok')
    if (r.status !== 'ok') return
    const porNombre = Object.fromEntries(r.entries.map((e) => [e.name, e]))
    expect(porNombre['b.log']).toMatchObject({ kind: 'file', ignored: true })
    expect(porNombre['a.txt']).toMatchObject({ kind: 'file', ignored: false })
    expect(porNombre['sub']).toMatchObject({ kind: 'dir' })
  })

  it('marca los enlaces que salen de la raíz y los rotos', async () => {
    const fuera = join(base, `fuera${n}`)
    mkdirSync(fuera)
    writeFileSync(join(root, 'dentro.txt'), 'x')
    symlinkSync(fuera, join(root, 'salida'))
    symlinkSync(join(root, 'no-existe'), join(root, 'roto'))
    symlinkSync(join(root, 'dentro.txt'), join(root, 'interno'))
    const r = await svc.list(root, '')
    if (r.status !== 'ok') throw new Error('debía listar')
    const kinds = Object.fromEntries(r.entries.map((e) => [e.name, e.kind]))
    expect(kinds['salida']).toBe('link-outside')
    expect(kinds['roto']).toBe('link-broken')
    expect(kinds['interno']).toBe('file')
  })

  it('en una raíz no permitida devuelve not-allowed', async () => {
    permitido = false
    expect(await svc.list(root, '')).toEqual({ status: 'not-allowed' })
  })

  it('una carpeta inexistente es missing', async () => {
    expect(await svc.list(root, 'nada')).toEqual({ status: 'missing' })
  })

  it('una ruta que escapa de la raíz es not-allowed', async () => {
    expect(await svc.list(root, '../')).toEqual({ status: 'not-allowed' })
  })
})

describe('read', () => {
  it('lee el texto y devuelve el hash del contenido crudo', async () => {
    writeFileSync(join(root, 'a.txt'), 'hola\r\n')
    expect(await svc.read(root, 'a.txt')).toEqual({ status: 'ok', text: 'hola\r\n', hash: hashOf(Buffer.from('hola\r\n')) })
  })

  it('con más de 2 MB devuelve too-big', async () => {
    writeFileSync(join(root, 'g.txt'), Buffer.alloc(MAX_EDIT_BYTES + 1, 0x61))
    expect(await svc.read(root, 'g.txt')).toEqual({ status: 'too-big', size: MAX_EDIT_BYTES + 1 })
  })

  it('un byte nulo en los primeros 8 KB es binary', async () => {
    writeFileSync(join(root, 'b.bin'), Buffer.from([0x41, 0x00, 0x42]))
    expect(await svc.read(root, 'b.bin')).toEqual({ status: 'binary' })
  })

  it('UTF-8 inválido es binary', async () => {
    writeFileSync(join(root, 'i.txt'), Buffer.from([0xff, 0xfe, 0x41]))
    expect(await svc.read(root, 'i.txt')).toEqual({ status: 'binary' })
  })

  it('conserva el BOM en el texto', async () => {
    writeFileSync(join(root, 'bom.txt'), '﻿a')
    const r = await svc.read(root, 'bom.txt')
    expect(r).toMatchObject({ status: 'ok', text: '﻿a' })
  })

  it('inexistente es missing y no permitida es not-allowed', async () => {
    expect(await svc.read(root, 'nada.txt')).toEqual({ status: 'missing' })
    permitido = false
    expect(await svc.read(root, 'nada.txt')).toEqual({ status: 'not-allowed' })
  })

  it('un archivo sin permiso de lectura es unreadable, no missing', async () => {
    const p = join(root, 'cerrado.txt')
    writeFileSync(p, 'secreto')
    chmodSync(p, 0o000)
    try {
      expect(await svc.read(root, 'cerrado.txt')).toEqual({ status: 'unreadable' })
    } finally {
      chmodSync(p, 0o644)
    }
  })

  it('un archivo dentro de una carpeta sin permiso de paso es unreadable', async () => {
    mkdirSync(join(root, 'cerrada'))
    writeFileSync(join(root, 'cerrada', 'a.txt'), 'x')
    chmodSync(join(root, 'cerrada'), 0o000)
    try {
      expect(await svc.read(root, 'cerrada/a.txt')).toEqual({ status: 'unreadable' })
    } finally {
      chmodSync(join(root, 'cerrada'), 0o755)
    }
  })

  it('una ruta que pasa por un archivo como si fuera carpeta es missing', async () => {
    writeFileSync(join(root, 'f.txt'), 'x')
    expect(await svc.read(root, 'f.txt/otro')).toEqual({ status: 'missing' })
  })

  it('una carpeta no se lee como archivo', async () => {
    mkdirSync(join(root, 'd'))
    expect(await svc.read(root, 'd')).toEqual({ status: 'missing' })
  })

  it('en macOS \\ es parte del nombre: a\\b.txt y ..\\x son archivos de la raíz, no rutas', async () => {
    writeFileSync(join(root, 'a\\b.txt'), 'uno')
    writeFileSync(join(root, '..\\x'), 'dos')
    expect(await svc.read(root, 'a\\b.txt')).toMatchObject({ status: 'ok', text: 'uno' })
    expect(await svc.read(root, '..\\x')).toMatchObject({ status: 'ok', text: 'dos' })
    // Una subida de verdad sigue negada.
    expect(await svc.read(root, '../x')).toEqual({ status: 'not-allowed' })
  })
})

describe('write', () => {
  it('con el hash correcto guarda y conserva el modo', async () => {
    const p = join(root, 's.sh')
    writeFileSync(p, 'uno')
    chmodSync(p, 0o755)
    const r = await svc.write(root, 's.sh', 'dos', hashOf(Buffer.from('uno')))
    expect(r).toEqual({ status: 'saved', hash: hashOf(Buffer.from('dos')) })
    expect(readFileSync(p, 'utf8')).toBe('dos')
    expect(statSync(p).mode & 0o777).toBe(0o755)
  })

  it('con un hash viejo devuelve conflict y no toca el disco', async () => {
    const p = join(root, 'c.txt')
    writeFileSync(p, 'actual')
    const r = await svc.write(root, 'c.txt', 'mio', hashOf(Buffer.from('viejo')))
    expect(r).toEqual({ status: 'conflict', diskHash: hashOf(Buffer.from('actual')) })
    expect(readFileSync(p, 'utf8')).toBe('actual')
  })

  it('con null sobre un archivo existente devuelve conflict', async () => {
    writeFileSync(join(root, 'e.txt'), 'ya estaba')
    const r = await svc.write(root, 'e.txt', 'mio', null)
    expect(r.status).toBe('conflict')
    expect(readFileSync(join(root, 'e.txt'), 'utf8')).toBe('ya estaba')
  })

  it('con null crea un archivo que no existe', async () => {
    const r = await svc.write(root, 'nuevo.txt', 'hola', null)
    expect(r).toEqual({ status: 'saved', hash: hashOf(Buffer.from('hola')) })
    expect(readFileSync(join(root, 'nuevo.txt'), 'utf8')).toBe('hola')
  })

  it('con un hash esperado y el archivo borrado devuelve conflict con diskHash null', async () => {
    expect(await svc.write(root, 'borrado.txt', 'x', 'abc')).toEqual({ status: 'conflict', diskHash: null })
  })

  it('no deja temporales en la carpeta', async () => {
    writeFileSync(join(root, 't.txt'), 'a')
    await svc.write(root, 't.txt', 'b', hashOf(Buffer.from('a')))
    await svc.write(root, 't.txt', 'c', 'incorrecto')
    expect(readdirSync(root)).toEqual(['t.txt'])
  })

  it('si falla el renombrado, borra el temporal, devuelve error y no toca el original', async () => {
    writeFileSync(join(root, 'r.txt'), 'a')
    const fallido = new FileService({
      roots,
      gitIgnored: async () => ignorados,
      rename: async () => {
        // El temporal ya existe en este punto.
        expect(readdirSync(root).some((x) => x.includes('.termia-'))).toBe(true)
        throw new Error('fallo forzado')
      }
    })
    const r = await fallido.write(root, 'r.txt', 'b', hashOf(Buffer.from('a')))
    expect(r).toEqual({ status: 'error' })
    expect(readdirSync(root)).toEqual(['r.txt'])
    expect(readFileSync(join(root, 'r.txt'), 'utf8')).toBe('a')
  })

  it('si el destino es una carpeta devuelve error sin dejar nada', async () => {
    mkdirSync(join(root, 'dir'))
    expect(await svc.write(root, 'dir', 'x', null)).toEqual({ status: 'error' })
    expect(readdirSync(root)).toEqual(['dir'])
  })

  it('un enlace a un archivo dentro de la raíz se escribe en su destino real', async () => {
    writeFileSync(join(root, 'real.txt'), 'a')
    symlinkSync(join(root, 'real.txt'), join(root, 'enlace.txt'))
    const r = await svc.write(root, 'enlace.txt', 'b', hashOf(Buffer.from('a')))
    expect(r.status).toBe('saved')
    expect(readFileSync(join(root, 'real.txt'), 'utf8')).toBe('b')
    expect(readdirSync(root).sort()).toEqual(['enlace.txt', 'real.txt'])
  })

  it('en una raíz no permitida devuelve not-allowed', async () => {
    permitido = false
    expect(await svc.write(root, 'x.txt', 'x', null)).toEqual({ status: 'not-allowed' })
  })

  it('rechaza una ruta que escapa de la raíz', async () => {
    expect(await svc.write(root, '../x.txt', 'x', null)).toEqual({ status: 'not-allowed' })
  })
})

describe('gitIgnoredNames', () => {
  const vacio = { code: 1, stdout: '', stderr: '', timedOut: false, canceled: false, error: null }

  it('nunca ejecuta lo que configure el repo: sin bloqueos opcionales, sin fsmonitor y con el entorno de las herramientas', async () => {
    const run = vi.fn(async () => vacio)
    const env = { PATH: '/usr/bin:/bin', HOME: '/Users/u' }
    await gitIgnoredNames(run, '/p', 'src', ['a.log'], env)
    const [file, args, opts] = run.mock.calls[0] as unknown as [string, string[], { env?: Record<string, string>; input: string }]
    expect(file).toBe('git')
    expect(args).toEqual(['--no-optional-locks', '-c', 'core.fsmonitor=false', '-C', '/p', 'check-ignore', '-z', '--stdin'])
    expect(opts.env).toBe(env)
    expect(opts.input).toBe('src/a.log\0')
  })
})
