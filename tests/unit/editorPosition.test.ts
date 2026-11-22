import { Text } from '@codemirror/state'
import { describe, expect, it } from 'vitest'
import { cursorAt, rangeFor } from '../../src/renderer/src/editor/position'

const doc = Text.of(['uno', 'const foo = 1', 'tres'])

describe('rangeFor', () => {
  it('selecciona las columnas pedidas de la línea', () => {
    // La línea 2 empieza en 4 ("uno" + salto).
    expect(rangeFor(doc, { line: 2, from: 6, to: 9 })).toEqual({ anchor: 10, head: 13 })
  })

  it('sin columnas, pone el cursor al principio de la línea', () => {
    expect(rangeFor(doc, { line: 3 })).toEqual({ anchor: 18, head: 18 })
  })

  it('acota una línea o unas columnas que ya no existen', () => {
    expect(rangeFor(doc, { line: 99, from: 2, to: 50 })).toEqual({ anchor: 20, head: 22 })
    expect(rangeFor(doc, { line: 0 })).toEqual({ anchor: 0, head: 0 })
    expect(rangeFor(doc, { line: 1, from: 5, to: 2 })).toEqual({ anchor: 3, head: 3 })
  })
})

describe('cursorAt', () => {
  it('da la línea y la columna, desde 1', () => {
    expect(cursorAt(doc, 0)).toEqual({ line: 1, col: 1 })
    expect(cursorAt(doc, 15)).toEqual({ line: 2, col: 12 })
    expect(cursorAt(doc, doc.length)).toEqual({ line: 3, col: 5 })
  })
})
