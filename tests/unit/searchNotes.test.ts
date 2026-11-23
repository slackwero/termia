import { describe, expect, it } from 'vitest'
import { countHits, searchNotes } from '../../src/renderer/src/components/tools/searchNotes'
import type { SearchFile } from '../../src/shared/search'

// Un archivo con una línea por cada número de coincidencias dado.
const archivo = (rel: string, ...hits: number[]): SearchFile => ({
  rel,
  matches: hits.map((h, i) => ({ line: i + 1, text: 'x', ranges: [[0, 1]], rangeColumns: [[0, 1]], hits: h, columns: [0, 1] }))
})

describe('countHits', () => {
  it('cuenta las coincidencias de cada línea, no los rangos que se ven', () => {
    expect(countHits(archivo('a', 3, 1))).toBe(4)
  })
})

describe('searchNotes', () => {
  it('sin nada que mostrar dice que no hay resultados', () => {
    expect(searchNotes({ files: [], truncated: false })).toEqual({ limit: null, skipped: null, empty: true })
  })

  it('cortada por el tope dice cuántas coincidencias se muestran: las 2000', () => {
    const r = searchNotes({ files: [archivo('a', 1500), archivo('b', 500)], truncated: true })
    expect(r.limit).toBe('Se muestran las primeras 2000 coincidencias. Afina la búsqueda para ver el resto.')
    expect(r.empty).toBe(false)
  })

  it('cortada por el tamaño de la salida dice las que de verdad se muestran', () => {
    expect(searchNotes({ files: [archivo('a', 2, 1)], truncated: true }).limit).toBe(
      'Se muestran las primeras 3 coincidencias. Afina la búsqueda para ver el resto.'
    )
    expect(searchNotes({ files: [archivo('a', 1)], truncated: true }).limit).toBe(
      'Se muestra solo la primera coincidencia. Afina la búsqueda para ver el resto.'
    )
    expect(searchNotes({ files: [], truncated: true })).toEqual({
      limit: 'La búsqueda devolvía demasiados datos y se cortó. Afina la búsqueda.',
      skipped: null,
      empty: false
    })
  })

  it('avisa de las líneas demasiado largas que no se muestran, y entonces no dice «Sin resultados»', () => {
    expect(searchNotes({ files: [], truncated: false, skipped: 1 })).toEqual({
      limit: null,
      skipped: 'Una línea es demasiado larga y no se muestra (de un archivo minificado, por ejemplo).',
      empty: false
    })
    expect(searchNotes({ files: [archivo('a', 1)], truncated: false, skipped: 3 }).skipped).toBe(
      '3 líneas son demasiado largas y no se muestran (de archivos minificados, por ejemplo).'
    )
  })
})
