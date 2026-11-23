import { EditorSelection } from '@codemirror/state'
import { describe, expect, it } from 'vitest'
import { decideOnChange, isTabDirty, remapSelection, replacementFor } from '../../src/renderer/src/editor/reload'

const A = 'a'.repeat(64)
const B = 'b'.repeat(64)

describe('decideOnChange', () => {
  it('una pestaña limpia se recarga sola', () => {
    expect(decideOnChange({ dirty: false, keepMine: false, diskHash: A }, { hash: B })).toBe('reload')
  })

  it('una pestaña con cambios sin guardar muestra el aviso, sin recargar', () => {
    expect(decideOnChange({ dirty: true, keepMine: false, diskHash: A }, { hash: B })).toBe('banner-changed')
  })

  it('un archivo borrado muestra su aviso, con o sin cambios', () => {
    expect(decideOnChange({ dirty: false, keepMine: false, diskHash: A }, { hash: null })).toBe('banner-deleted')
    expect(decideOnChange({ dirty: true, keepMine: false, diskHash: A }, { hash: null })).toBe('banner-deleted')
    expect(decideOnChange({ dirty: true, keepMine: true, diskHash: A }, { hash: null })).toBe('banner-deleted')
  })

  it('con «Mantener el mío», el mismo cambio que se aceptó pisar no avisa de nuevo', () => {
    expect(decideOnChange({ dirty: true, keepMine: true, diskHash: B }, { hash: B })).toBe('ignore')
  })

  it('un hash igual al que conoce el editor se ignora, aunque no haya «Mantener el mío» (su propio guardado)', () => {
    expect(decideOnChange({ dirty: false, keepMine: false, diskHash: A }, { hash: A })).toBe('ignore')
    expect(decideOnChange({ dirty: true, keepMine: false, diskHash: A }, { hash: A })).toBe('ignore')
  })

  it('un borrado que el editor ya conoce se ignora', () => {
    expect(decideOnChange({ dirty: false, keepMine: false, diskHash: null }, { hash: null })).toBe('ignore')
  })

  it('con «Mantener el mío», un cambio nuevo vuelve a avisar, aunque la pestaña haya quedado limpia', () => {
    const C = 'c'.repeat(64)
    expect(decideOnChange({ dirty: true, keepMine: true, diskHash: B }, { hash: C })).toBe('banner-changed')
    expect(decideOnChange({ dirty: false, keepMine: true, diskHash: B }, { hash: C })).toBe('banner-changed')
  })

  it('un archivo borrado que vuelve a aparecer se recarga si la pestaña está limpia', () => {
    expect(decideOnChange({ dirty: false, keepMine: false, diskHash: null }, { hash: B })).toBe('reload')
    expect(decideOnChange({ dirty: true, keepMine: false, diskHash: null }, { hash: B })).toBe('banner-changed')
  })
})

describe('remapSelection', () => {
  const OLD = 'uno\ndos\ntres\ncuatro'

  it('si Claude inserta líneas arriba, el cursor sigue al mismo texto', () => {
    // "tr|es": en el texto nuevo, la línea de "tres" empieza 5 más adelante.
    const out = remapSelection(OLD, 'cero\nuno\ndos\ntres\ncuatro', EditorSelection.single(8 + 2))
    expect(out.main.head).toBe(13 + 2)
    expect(out.main.empty).toBe(true)
  })

  it('si Claude borra líneas arriba, el cursor sigue al mismo texto', () => {
    const out = remapSelection(OLD, 'tres\ncuatro', EditorSelection.single(8 + 2))
    expect(out.main.head).toBe(2)
  })

  it('un cursor al principio de la línea sobre la que se insertan líneas sigue a esa línea', () => {
    // "|tres", y Claude pone una línea justo antes.
    const out = remapSelection(OLD, 'uno\ndos\nnueva\ntres\ncuatro', EditorSelection.single(8))
    expect(out.main.head).toBe(14)
  })

  it('dentro de lo que cambió, el cursor queda en la misma línea y columna', () => {
    // Línea 3, columna 2: "tr|es", dentro del tramo que cambió. En el texto
    // nuevo, la línea 3 empieza en 12.
    const out = remapSelection(OLD, 'uno uno\ndos\ntres!\ncuatro', EditorSelection.single(8 + 2))
    expect(out.main.head).toBe(12 + 2)
    expect(out.main.empty).toBe(true)
  })

  it('con cambios arriba y abajo del cursor, queda en la misma línea y columna', () => {
    // El cambio mínimo va de la primera a la última línea; la del cursor no cambió.
    const out = remapSelection(OLD, 'UNO\ndos\ntres\nCUATRO', EditorSelection.single(8 + 2))
    expect(out.main.head).toBe(8 + 2)
  })

  it('con el texto acortado, acota la línea y la columna al largo nuevo', () => {
    // Línea 4, columna 5: "cuatr|o". El texto nuevo tiene 2 líneas.
    const sel = EditorSelection.single(13 + 5)
    const out = remapSelection(OLD, 'uno\nd', sel)
    // Última línea ("d", desde 4), al final.
    expect(out.main.head).toBe(5)

    // La misma línea, más corta: la columna queda al final de la línea.
    const enLinea = remapSelection(OLD, 'uno\ndos\nt\ncuatro', EditorSelection.single(8 + 3))
    expect(enLinea.main.head).toBe(8 + 1)
  })

  it('conserva las selecciones de rango, varias selecciones y cuál es la principal', () => {
    const sel = EditorSelection.create([EditorSelection.range(1, 6), EditorSelection.cursor(13 + 2)], 1)
    const out = remapSelection(OLD, 'uno\ndos\ntres\ncuatro\ncinco', sel)
    expect(out.ranges.map((r) => [r.anchor, r.head])).toEqual([
      [1, 6],
      [15, 15]
    ])
    expect(out.mainIndex).toBe(1)
  })

  it('sobre un texto vacío, todo va al principio', () => {
    const out = remapSelection(OLD, '', EditorSelection.single(2, 12))
    expect([out.main.anchor, out.main.head]).toEqual([0, 0])
  })
})

describe('replacementFor', () => {
  // Aplica el cambio al texto viejo: debe dar el nuevo.
  const apply = (old: string, c: { from: number; to: number; insert: string }) => old.slice(0, c.from) + c.insert + old.slice(c.to)

  it('reemplaza solo lo que cambió, para que el resto del documento no se mueva', () => {
    const old = 'uno\ndos\ntres'
    expect(replacementFor(old, old + '\nnuevo')).toEqual({ from: 12, to: 12, insert: '\nnuevo' })
    expect(replacementFor(old, 'uno\nDOS\ntres')).toEqual({ from: 4, to: 7, insert: 'DOS' })
    expect(replacementFor(old, 'tres')).toEqual({ from: 0, to: 8, insert: '' })
  })

  it('sin diferencias no cambia nada', () => {
    expect(replacementFor('igual', 'igual')).toEqual({ from: 5, to: 5, insert: '' })
  })

  it('una repetición no hace que el prefijo y el sufijo se pisen', () => {
    for (const [old, next] of [
      ['aaa', 'aa'],
      ['aa', 'aaa'],
      ['abab', 'ab'],
      ['', 'x'],
      ['x', '']
    ] as const) {
      const c = replacementFor(old, next)
      expect(c.from).toBeLessThanOrEqual(c.to)
      expect(apply(old, c)).toBe(next)
    }
  })

  it('no corta un carácter de dos unidades por la mitad', () => {
    // 😀 y 😃 comparten la primera unidad (el sustituto alto).
    const c = replacementFor('a😀b', 'a😃b')
    expect(c).toEqual({ from: 1, to: 3, insert: '😃' })
  })
})

describe('isTabDirty', () => {
  it('un archivo borrado por fuera cuenta como sin guardar, aunque el texto no haya cambiado', () => {
    expect(isTabDirty(false, null)).toBe(true)
    expect(isTabDirty(false, A)).toBe(false)
    expect(isTabDirty(true, A)).toBe(true)
  })
})
