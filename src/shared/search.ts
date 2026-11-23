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
  // La línea tal como se muestra: recortada alrededor de la primera coincidencia si es larga.
  text: string
  // Rangos en unidades de JS (UTF-16) sobre `text`.
  ranges: Array<[number, number]>
  // Las columnas (desde 0, en unidades de JS) de cada rango de `ranges`, sobre la
  // línea completa: un clic en una coincidencia abre la suya.
  rangeColumns: Array<[number, number]>
  // Cuántas coincidencias de la línea cuentan para el tope: todas las que se
  // guardaron, aunque el recorte deje ver menos rangos.
  hits: number
  // Columnas (desde 0, en unidades de JS) de la coincidencia que se selecciona
  // al abrir el archivo, sobre la línea completa: no dependen del recorte.
  columns: [number, number] | null
}

export interface SearchFile {
  rel: string
  matches: SearchMatch[]
}

export type SearchResult =
  | {
      status: 'ok'
      files: SearchFile[]
      total: number
      // Se cortó: por el tope de coincidencias o porque rg devolvía demasiados datos.
      truncated: boolean
      // Líneas demasiado largas para mostrarlas (de archivos minificados, por
      // ejemplo), que no se procesaron. Solo está si hubo alguna.
      skipped?: number
    }
  | { status: 'invalid-regex' }
  | { status: 'timeout' }
  | { status: 'no-rg' }
  // rg terminó mal por algo que no es la expresión: una señal externa, un error propio.
  | { status: 'failed' }
  | { status: 'canceled' }
  | { status: 'not-allowed' }
  | { status: 'too-broad' }

export const MAX_MATCHES = 2000

// Tiempo máximo de una búsqueda: pasado esto se corta y se avisa.
export const SEARCH_TIMEOUT_MS = 20_000
