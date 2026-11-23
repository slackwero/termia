import type { SearchFile } from '../../../../shared/search'

// Lo encontrado en un archivo: cada coincidencia cuenta, aunque haya varias en
// una línea y el recorte deje ver menos. Es lo mismo que cuenta el tope.
export const countHits = (f: SearchFile): number => f.matches.reduce((n, m) => n + m.hits, 0)

export interface SearchNotes {
  // La búsqueda se cortó: cuántas coincidencias se muestran.
  limit: string | null
  // Hubo líneas demasiado largas que no se muestran.
  skipped: string | null
  // No hay nada que mostrar ni de qué avisar: «Sin resultados».
  empty: boolean
}

// Los avisos sobre los resultados de una búsqueda. El de la búsqueda cortada
// dice las coincidencias que de verdad se ven: las 2000 del tope o menos, si se
// cortó porque rg devolvía demasiados datos.
export function searchNotes(r: { files: SearchFile[]; truncated: boolean; skipped?: number }): SearchNotes {
  let limit: string | null = null
  if (r.truncated) {
    const shown = r.files.reduce((n, f) => n + countHits(f), 0)
    if (shown === 0) limit = 'La búsqueda devolvía demasiados datos y se cortó. Afina la búsqueda.'
    else if (shown === 1) limit = 'Se muestra solo la primera coincidencia. Afina la búsqueda para ver el resto.'
    else limit = `Se muestran las primeras ${shown} coincidencias. Afina la búsqueda para ver el resto.`
  }
  const n = r.skipped ?? 0
  let skipped: string | null = null
  if (n === 1) skipped = 'Una línea es demasiado larga y no se muestra (de un archivo minificado, por ejemplo).'
  else if (n > 1) skipped = `${n} líneas son demasiado largas y no se muestran (de archivos minificados, por ejemplo).`
  return { limit, skipped, empty: r.files.length === 0 && limit === null && skipped === null }
}
