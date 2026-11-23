import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { compareEntries, type DirEntry } from '../../src/shared/files'
import { joinFormat, splitFormat } from '../../src/shared/textFormat'

describe('el código fuente', () => {
  it('no tiene un BOM literal: es invisible y se borra sin querer; se escribe \\uFEFF', () => {
    const conBom: string[] = []
    for (const dir of ['src', 'tests']) {
      for (const f of readdirSync(dir, { recursive: true, encoding: 'utf8' })) {
        if (!/\.(ts|tsx)$/.test(f)) continue
        if (readFileSync(join(dir, f), 'utf8').includes('\uFEFF')) conBom.push(join(dir, f))
      }
    }
    expect(conBom).toEqual([])
  })
})

describe('splitFormat y joinFormat', () => {
  it.each([
    ['CRLF con salto final', 'a\r\nb\r\n'],
    ['sin salto final', 'a\nb'],
    ['con BOM', '\uFEFFa\n'],
    ['vacío', ''],
    ['solo un salto', '\n']
  ])('devuelven el original byte por byte: %s', (_nombre, raw) => {
    const { text, ...formato } = splitFormat(raw)
    expect(joinFormat(text, formato)).toBe(raw)
  })

  it('entrega el texto con LF y sin BOM', () => {
    const f = splitFormat('\uFEFFa\r\nb\r\n')
    expect(f).toMatchObject({ eol: 'crlf', finalNewline: true, bom: true })
    expect(f.text).toBe('a\nb')
  })

  it.each([
    ['en un archivo LF', '10%\r20%\r100%\nlisto\n', 'lf', '10%\r20%\r100%\nlisto'],
    ['en un archivo CRLF', 'a\rb\r\nc\r\n', 'crlf', 'a\rb\nc'],
    ['justo antes de un CRLF', 'a\r\r\nb\r\n', 'crlf', 'a\r\nb'],
    ['al final, sin salto final', 'a\nb\r', 'lf', 'a\nb\r']
  ])('un \\r suelto es parte de su línea y vuelve tal cual: %s', (_nombre, raw, eol, texto) => {
    const { text, ...formato } = splitFormat(raw)
    expect(formato.eol).toBe(eol)
    expect(text).toBe(texto)
    expect(joinFormat(text, formato)).toBe(raw)
  })

  it('editar el texto LF y unir conserva CRLF', () => {
    const { text, ...formato } = splitFormat('a\r\nb\r\n')
    expect(joinFormat(text + '\nc', formato)).toBe('a\r\nb\r\nc\r\n')
  })
})

describe('formato mixto', () => {
  it('gana el salto de línea de la mayoría y todo queda con ese', () => {
    const { text, ...formato } = splitFormat('a\nb\nc\r\nd\n')
    expect(formato.eol).toBe('lf')
    expect(joinFormat(text, formato)).toBe('a\nb\nc\nd\n')
  })

  it('con mayoría CRLF todo queda en CRLF', () => {
    const { text, ...formato } = splitFormat('a\r\nb\r\nc\nd')
    expect(formato.eol).toBe('crlf')
    expect(joinFormat(text, formato)).toBe('a\r\nb\r\nc\r\nd')
  })

  it('un empate se resuelve con LF', () => {
    expect(splitFormat('a\r\nb\n').eol).toBe('lf')
  })
})

describe('compareEntries', () => {
  it('pone las carpetas primero y ordena sin distinguir mayúsculas', () => {
    const e = (name: string, kind: DirEntry['kind'] = 'file'): DirEntry => ({ name, kind, ignored: false })
    const lista = [e('b.txt'), e('docs', 'dir'), e('.git', 'dir'), e('A.md')]
    expect(lista.sort(compareEntries).map((x) => x.name)).toEqual(['.git', 'docs', 'A.md', 'b.txt'])
  })

  it('un enlace que sale de la raíz, aunque apunte a una carpeta, y uno roto van entre los archivos', () => {
    const e = (name: string, kind: DirEntry['kind']): DirEntry => ({ name, kind, ignored: false })
    const lista = [e('zeta', 'dir'), e('b-afuera', 'link-outside'), e('c.txt', 'file'), e('a-roto', 'link-broken')]
    expect(lista.sort(compareEntries).map((x) => x.name)).toEqual(['zeta', 'a-roto', 'b-afuera', 'c.txt'])
  })
})
