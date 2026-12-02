import { existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { readJson, writeJsonAtomic, writeJsonAtomicSync } from '../../src/main/store/jsonFile'

const isNumbers = (x: unknown): x is number[] => Array.isArray(x) && x.every((n) => typeof n === 'number')

function dir(): string {
  return mkdtempSync(join(tmpdir(), 'termia-json-'))
}

describe('readJson', () => {
  it('sin archivo devuelve el valor por defecto', async () => {
    const d = dir()
    expect(await readJson(join(d, 'x.json'), isNumbers, [])).toEqual([])
    expect(readdirSync(d)).toEqual([])
  })
  it('lee un archivo válido', async () => {
    const f = join(dir(), 'x.json')
    writeFileSync(f, '[1,2]')
    expect(await readJson(f, isNumbers, [])).toEqual([1, 2])
  })
  it('un JSON dañado se renombra a .bak', async () => {
    const f = join(dir(), 'x.json')
    writeFileSync(f, '{')
    expect(await readJson(f, isNumbers, [])).toEqual([])
    expect(existsSync(f)).toBe(false)
    expect(readFileSync(`${f}.bak`, 'utf8')).toBe('{')
  })
  it('un formato inesperado se renombra a .bak', async () => {
    const f = join(dir(), 'x.json')
    writeFileSync(f, '{"a":1}')
    expect(await readJson(f, isNumbers, [])).toEqual([])
    expect(existsSync(`${f}.bak`)).toBe(true)
  })
  it('un archivo de más de 1 MB cuenta como dañado', async () => {
    const f = join(dir(), 'x.json')
    writeFileSync(f, `[${'1,'.repeat(600_000)}1]`)
    expect(await readJson(f, isNumbers, [])).toEqual([])
    expect(existsSync(`${f}.bak`)).toBe(true)
  })
})

describe('writeJsonAtomic', () => {
  it('escribe el archivo y no deja temporales', async () => {
    const d = dir()
    const f = join(d, 'sub', 'x.json')
    await writeJsonAtomic(f, [3])
    expect(JSON.parse(readFileSync(f, 'utf8'))).toEqual([3])
    expect(readdirSync(join(d, 'sub'))).toEqual(['x.json'])
  })
})

describe('writeJsonAtomicSync', () => {
  it('escribe lo mismo que writeJsonAtomic y no deja temporales', async () => {
    const d = dir()
    await writeJsonAtomic(join(d, 'a.json'), { x: [1, 'ñ'] })
    writeJsonAtomicSync(join(d, 'b.json'), { x: [1, 'ñ'] })
    expect(readFileSync(join(d, 'b.json'), 'utf8')).toBe(readFileSync(join(d, 'a.json'), 'utf8'))
    expect(readdirSync(d).sort()).toEqual(['a.json', 'b.json'])
  })
  it('crea la carpeta si no existe', () => {
    const f = join(dir(), 'sub', 'c.json')
    writeJsonAtomicSync(f, [1])
    expect(existsSync(f)).toBe(true)
  })
})
