import { useSyncExternalStore } from 'react'

// Lo que el usuario escribió en la búsqueda del panel. Vive fuera del
// componente para sobrevivir a cambiar de pestaña del panel y de proyecto: el
// campo se queda con lo escrito y solo cambian los resultados.

export interface SearchInput {
  query: string
  caseSensitive: boolean
  regex: boolean
  // Cada pedido de llevar el foco al campo (⇧⌘F) trae un número nuevo.
  focusSeq: number
  // Cuándo se hizo el último pedido de foco (Date.now()).
  focusAt: number
}

let input: SearchInput = { query: '', caseSensitive: false, regex: false, focusSeq: 0, focusAt: 0 }
const listeners = new Set<() => void>()

function set(next: Partial<SearchInput>): void {
  input = { ...input, ...next }
  for (const l of listeners) l()
}

export function useSearchInput(): SearchInput {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => input
  )
}

export function setSearchQuery(query: string): void {
  set({ query })
}

export function toggleSearchCase(): void {
  set({ caseSensitive: !input.caseSensitive })
}

export function toggleSearchRegex(): void {
  set({ regex: !input.regex })
}

// ⇧⌘F: lleva el foco al campo y, si hay texto seleccionado, lo deja como búsqueda.
export function requestSearchFocus(prefill?: string): void {
  set({ focusSeq: input.focusSeq + 1, focusAt: Date.now(), ...(prefill ? { query: prefill } : {}) })
}
