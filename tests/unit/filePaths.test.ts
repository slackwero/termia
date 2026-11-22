import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { isTooBroad } from '../../src/shared/rootRules'
import { resolveInside } from '../../src/main/files/paths'

describe('isTooBroad', () => {
  it('rechaza la raíz del disco, el home, sus antecesores y todo Library', () => {
    expect(isTooBroad('/', '/Users/u')).toBe(true)
    expect(isTooBroad('/Users', '/Users/u')).toBe(true)
    expect(isTooBroad('/Users/u', '/Users/u')).toBe(true)
    expect(isTooBroad('/Users/u/', '/Users/u')).toBe(true)
    expect(isTooBroad('/Users/u/Library', '/Users/u')).toBe(true)
    expect(isTooBroad('/Users/u/Library/Caches/x', '/Users/u')).toBe(true)
  })

  it('acepta una carpeta de proyecto bajo el home', () => {
    expect(isTooBroad('/Users/u/proyectos', '/Users/u')).toBe(false)
    expect(isTooBroad('/Users/u/LibraryX', '/Users/u')).toBe(false)
  })
})

describe('resolveInside', () => {
  let base: string
  let root: string
  let otro: string

  beforeEach(() => {
    base = realpathSync(mkdtempSync(join(tmpdir(), 'termia-paths-')))
    root = join(base, 'root')
    otro = join(base, 'otro')
    mkdirSync(join(root, 'a'), { recursive: true })
    mkdirSync(otro)
    writeFileSync(join(root, 'a', 'b.txt'), 'x')
  })
  afterEach(() => rmSync(base, { recursive: true, force: true }))

  it('resuelve un archivo existente dentro de la raíz', async () => {
    const r = await resolveInside(root, 'a/b.txt')
    expect(r).toEqual({ abs: join(root, 'a', 'b.txt'), real: join(root, 'a', 'b.txt') })
  })

  it('rechaza rutas absolutas y componentes ..', async () => {
    expect(await resolveInside(root, '../x')).toBeNull()
    expect(await resolveInside(root, '/etc/passwd')).toBeNull()
    expect(await resolveInside(root, 'a/../../x')).toBeNull()
  })

  it('rechaza un symlink que sale de la raíz', async () => {
    symlinkSync(otro, join(root, 'fuera'))
    expect(await resolveInside(root, 'fuera')).toBeNull()
    expect(await resolveInside(root, 'fuera/nuevo.txt')).toBeNull()
  })

  it('rechaza un symlink colgante aunque el destino no exista', async () => {
    symlinkSync(join(otro, 'no-existe'), join(root, 'colgante'))
    expect(await resolveInside(root, 'colgante')).toBeNull()
  })

  it('rechaza un bucle de symlinks sin colgarse', async () => {
    symlinkSync(join(root, 'b'), join(root, 'a2'))
    symlinkSync(join(root, 'a2'), join(root, 'b'))
    expect(await resolveInside(root, 'a2')).toBeNull()
  })

  it('resuelve un archivo nuevo en una carpeta existente', async () => {
    const r = await resolveInside(root, 'a/nuevo.txt')
    expect(r).toEqual({ abs: join(root, 'a', 'nuevo.txt'), real: join(root, 'a', 'nuevo.txt') })
  })

  it('rechaza un archivo nuevo en una carpeta que no existe', async () => {
    expect(await resolveInside(root, 'nada/nuevo.txt')).toBeNull()
  })
})
