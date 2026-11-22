import { describe, expect, it } from 'vitest'
import { compareEntries, type DirEntry } from '../../src/shared/files'
import { joinFormat, splitFormat } from '../../src/shared/textFormat'

describe('splitFormat y joinFormat', () => {
  it.each([
    ['CRLF con salto final', 'a\r\nb\r\n'],
    ['sin salto final', 'a\nb'],
    ['con BOM', '﻿a\n'],
    ['vacío', ''],
    ['solo un salto', '\n']
  ])('devuelven el original byte por byte: %s', (_nombre, raw) => {
    const { text, ...formato } = splitFormat(raw)
    expect(joinFormat(text, formato)).toBe(raw)
  })

  it('entrega el texto con LF y sin BOM', () => {
    const f = splitFormat('﻿a\r\nb\r\n')
    expect(f).toMatchObject({ eol: 'crlf', finalNewline: true, bom: true })
    expect(f.text).toBe('a\nb')
  })

  it('editar el texto LF y unir conserva CRLF', () => {
    const { text, ...formato } = splitFormat('a\r\nb\r\n')
    expect(joinFormat(text + '\nc', formato)).toBe('a\r\nb\r\nc\r\n')
  })
})

describe('compareEntries', () => {
  it('pone las carpetas primero y ordena sin distinguir mayúsculas', () => {
    const e = (name: string, kind: DirEntry['kind'] = 'file'): DirEntry => ({ name, kind, ignored: false })
    const lista = [e('b.txt'), e('docs', 'dir'), e('.git', 'dir'), e('A.md')]
    expect(lista.sort(compareEntries).map((x) => x.name)).toEqual(['.git', 'docs', 'A.md', 'b.txt'])
  })
})
