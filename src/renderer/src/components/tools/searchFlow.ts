import { SEARCH_TIMEOUT_MS, type SearchMatch, type SearchRequest, type SearchResult } from '../../../../shared/search'

// El flujo de la búsqueda de la vista, sin React: así se prueba con
// temporizadores falsos.

// La pausa tras cada tecla antes de buscar.
export const DEBOUNCE_MS = 250
// Ante «carpeta no permitida» se reintenta una sola vez, pasado este tiempo: el
// proceso principal recalcula las carpetas de las consolas cuando le piden una
// que no conoce, y el reintento cubre la que pidió justo durante otro cálculo.
export const RETRY_MS = 500
// Un pedido de foco (⇧⌘F) más viejo que esto ya no se atiende: si el campo no
// estaba (el panel sin proyecto) y se monta mucho después, no debe robar el foco.
export const FOCUS_FRESH_MS = 1500

const MESSAGES = {
  'invalid-regex': 'La expresión regular no es válida.',
  timeout: `La búsqueda tardó más de ${SEARCH_TIMEOUT_MS / 1000} s y se cortó. Afina lo que buscas.`,
  'no-rg': 'No se encontró ripgrep: la búsqueda no está disponible.',
  'not-allowed': 'TermIA no puede buscar en esta carpeta: no es la de ninguna consola abierta.',
  'too-broad': 'Abre una consola dentro de una carpeta de proyecto.',
  failed: 'La búsqueda falló.'
} as const

export type ErrorStatus = keyof typeof MESSAGES

export function messageFor(status: ErrorStatus): string {
  return MESSAGES[status]
}

export interface SearchApi {
  start(id: string, req: SearchRequest): Promise<SearchResult>
  cancel(id: string): void
}

export interface SearchEvents {
  // Hay un resultado para mostrar, de la raíz con la que se pidió.
  onResult(root: string, result: SearchResult): void
  // La búsqueda terminó sin resultado que mostrar (se canceló por fuera): deja de estar pendiente.
  onSettled(): void
}

// Lanza una búsqueda tras la pausa de la tecla y devuelve cómo limpiarla: cancela
// lo que esté en curso y hace que cualquier respuesta tardía se descarte.
export function runSearch(api: SearchApi, req: SearchRequest, ev: SearchEvents, nextId: () => string): () => void {
  let stale = false
  let id = ''
  let timer: ReturnType<typeof setTimeout> | undefined
  // Cada intento lleva un id nuevo y cancela el anterior (si sigue en curso).
  const run = (attempt: number): void => {
    const mine = nextId()
    id = mine
    void api.start(mine, req).then(
      (r) => {
        // Una respuesta de una búsqueda vieja se descarta.
        if (stale || id !== mine) return
        // Un canceled que no es de una búsqueda vieja viene de fuera (se cancelaron
        // todas, por ejemplo): no hay nada que mostrar, pero tampoco se espera más.
        if (r.status === 'canceled') return ev.onSettled()
        // Una carpeta recién cambiada pudo pedirse durante otro cálculo: se
        // reintenta una vez antes de decir que no se puede buscar.
        if (r.status === 'not-allowed' && attempt === 1) {
          timer = setTimeout(() => run(attempt + 1), RETRY_MS)
          return
        }
        ev.onResult(req.root, r)
      },
      () => {
        if (stale || id !== mine) return
        ev.onResult(req.root, { status: 'failed' })
      }
    )
  }
  timer = setTimeout(() => run(1), DEBOUNCE_MS)
  return () => {
    stale = true
    clearTimeout(timer)
    if (id !== '') api.cancel(id)
  }
}

// El último resultado recibido y la raíz con la que se pidió.
export interface SearchOutcome {
  root: string
  result: SearchResult
}

// Solo se pinta un resultado de la raíz actual: con la raíz nueva y el resultado
// viejo, un clic abriría la ruta vieja en la raíz nueva.
export function visibleResult(outcome: SearchOutcome | null, root: string): SearchResult | null {
  return outcome !== null && outcome.root === root ? outcome.result : null
}

// Los archivos plegados (por ruta relativa) de la raíz en que se plegaron.
export interface Folded {
  root: string
  rels: ReadonlySet<string>
}

const NONE: ReadonlySet<string> = new Set()

export function foldedIn(folded: Folded | null, root: string): ReadonlySet<string> {
  return folded !== null && folded.root === root ? folded.rels : NONE
}

export function toggleFolded(folded: Folded | null, root: string, rel: string): Folded {
  const next = new Set(foldedIn(folded, root))
  if (!next.delete(rel)) next.add(rel)
  return { root, rels: next }
}

// Si un pedido de foco se atiende ahora: uno nuevo (distinto del último atendido)
// y reciente. Un pedido viejo que nadie atendió (no había campo) se deja pasar.
export function shouldApplyFocus(input: { focusSeq: number; focusAt: number }, focusedSeq: number, now: number): boolean {
  return input.focusSeq !== focusedSeq && now - input.focusAt <= FOCUS_FRESH_MS
}

// Las columnas que se seleccionan al abrir la línea de un resultado: las de la
// coincidencia en que se hizo clic (su índice en `ranges`) o, si el clic fue en
// otra parte de la línea, las de la primera.
export function clickColumns(m: SearchMatch, range: number | undefined): [number, number] | null {
  return (range !== undefined ? m.rangeColumns[range] : undefined) ?? m.columns
}
