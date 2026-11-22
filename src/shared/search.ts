// Tipos de la búsqueda global del panel de herramientas. Los comparten el
// proceso principal y la interfaz.

export interface SearchRequest {
  root: string
  query: string
  caseSensitive: boolean
  regex: boolean
}

export interface SearchMatch {
  line: number
  text: string
  // Rangos en unidades de JS (UTF-16) sobre `text`.
  ranges: Array<[number, number]>
}

export interface SearchFile {
  rel: string
  matches: SearchMatch[]
}

export type SearchResult =
  | { status: 'ok'; files: SearchFile[]; total: number; truncated: boolean }
  | { status: 'invalid-regex' }
  | { status: 'timeout' }
  | { status: 'no-rg' }
  | { status: 'canceled' }
  | { status: 'not-allowed' }
  | { status: 'too-broad' }

export const MAX_MATCHES = 2000
