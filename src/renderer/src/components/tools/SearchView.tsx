import { useEffect, useRef, useState } from 'react'
import { SEARCH_TIMEOUT_MS, type SearchResult } from '../../../../shared/search'
import { setSearchQuery, toggleSearchCase, toggleSearchRegex, useSearchInput } from '../../state/searchState'
import { appStore } from '../../state/store'
import { FileIcon } from './fileIcons'
import { countHits, searchNotes } from './searchNotes'
import { lineSegments } from './searchSegments'

// La pausa tras cada tecla antes de buscar.
const DEBOUNCE_MS = 250
// Ante «carpeta no permitida» se reintenta una sola vez, pasado este tiempo: el
// proceso principal recalcula las carpetas de las consolas cuando le piden una
// que no conoce, y el reintento cubre la que pidió justo durante otro cálculo.
const RETRY_MS = 500

let searchSeq = 0
// El último pedido de foco ya atendido.
let focusedSeq = 0

const MESSAGES: Record<'invalid-regex' | 'timeout' | 'no-rg' | 'not-allowed' | 'too-broad' | 'failed', string> = {
  'invalid-regex': 'La expresión regular no es válida.',
  timeout: `La búsqueda tardó más de ${SEARCH_TIMEOUT_MS / 1000} s y se cortó. Afina lo que buscas.`,
  'no-rg': 'No se encontró ripgrep: la búsqueda no está disponible.',
  'not-allowed': 'TermIA no puede buscar en esta carpeta: no es la de ninguna consola abierta.',
  'too-broad': 'Abre una consola dentro de una carpeta de proyecto.',
  failed: 'La búsqueda falló.'
}

// La búsqueda global del proyecto del panel: busca mientras se escribe, cancela
// la anterior y agrupa los resultados por archivo.
export function SearchView({ root }: { root: string }): React.JSX.Element {
  const input = useSearchInput()
  const { query, caseSensitive, regex, focusSeq } = input
  const [result, setResult] = useState<SearchResult | null>(null)
  const [pending, setPending] = useState(false)
  // Los archivos plegados, de la búsqueda de este proyecto.
  const [folded, setFolded] = useState<Set<string>>(() => new Set())
  const fieldRef = useRef<HTMLInputElement>(null)
  const rootRef = useRef(root)

  // Solo un pedido nuevo (⇧⌘F) mueve el foco: abrir la pestaña o volver a ella
  // no le quita el foco a lo que lo tenía.
  useEffect(() => {
    if (focusSeq === focusedSeq) return
    focusedSeq = focusSeq
    fieldRef.current?.focus()
    fieldRef.current?.select()
  }, [focusSeq])

  useEffect(() => {
    if (rootRef.current !== root) {
      rootRef.current = root
      setResult(null)
      setFolded(new Set())
    }
    if (query === '') {
      setResult(null)
      setPending(false)
      return
    }
    setPending(true)
    let stale = false
    let id = ''
    let timer: ReturnType<typeof setTimeout> | undefined
    // Cada intento lleva un id nuevo y cancela el anterior (si sigue en curso).
    const run = (attempt: number): void => {
      const mine = `search-${++searchSeq}`
      id = mine
      void window.termia.search.start(mine, { root, query, caseSensitive, regex }).then(
        (r) => {
          // Una respuesta de una búsqueda vieja o cancelada se descarta.
          if (stale || id !== mine || r.status === 'canceled') return
          // Una carpeta recién cambiada pudo pedirse durante otro cálculo: se
          // reintenta una vez antes de decir que no se puede buscar.
          if (r.status === 'not-allowed' && attempt === 1) {
            timer = setTimeout(() => run(attempt + 1), RETRY_MS)
            return
          }
          setResult(r)
          setPending(false)
          setFolded(new Set())
        },
        () => {
          if (stale || id !== mine) return
          setResult({ status: 'no-rg' })
          setPending(false)
        }
      )
    }
    timer = setTimeout(() => run(1), DEBOUNCE_MS)
    return () => {
      stale = true
      clearTimeout(timer)
      if (id !== '') window.termia.search.cancel(id)
    }
  }, [root, query, caseSensitive, regex])

  const notes = result?.status === 'ok' ? searchNotes(result) : null

  const toggleFold = (rel: string): void =>
    setFolded((prev) => {
      const next = new Set(prev)
      if (!next.delete(rel)) next.add(rel)
      return next
    })

  return (
    <div className="search" data-testid="search-view">
      <div className="search__bar">
        <input
          ref={fieldRef}
          className="search__input"
          data-testid="search-input"
          type="text"
          placeholder="Buscar en los archivos"
          aria-label="Buscar en los archivos"
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          value={query}
          onChange={(e) => setSearchQuery(e.target.value)}
        />
        <button
          className={caseSensitive ? 'search__toggle search__toggle--on' : 'search__toggle'}
          data-testid="search-case"
          aria-pressed={caseSensitive}
          title="Distinguir mayúsculas"
          onClick={toggleSearchCase}
        >
          Aa
        </button>
        <button
          className={regex ? 'search__toggle search__toggle--on' : 'search__toggle'}
          data-testid="search-regex"
          aria-pressed={regex}
          title="Expresión regular"
          onClick={toggleSearchRegex}
        >
          .*
        </button>
      </div>
      {result !== null && result.status !== 'ok' && (
        <p className="search__note search__note--error" data-testid="search-error" role="alert">
          {MESSAGES[result.status as keyof typeof MESSAGES]}
        </p>
      )}
      {result?.status === 'ok' && notes !== null && (
        <div className="search__results" aria-busy={pending}>
          {notes.empty && <p className="search__note">Sin resultados.</p>}
          {notes.limit !== null && (
            <p className="search__note" data-testid="search-limit">
              {notes.limit}
            </p>
          )}
          {notes.skipped !== null && (
            <p className="search__note" data-testid="search-skipped">
              {notes.skipped}
            </p>
          )}
          {result.files.map((f) => {
            const open = !folded.has(f.rel)
            return (
              <div key={f.rel} className="search__file" data-testid="search-file" data-rel={f.rel}>
                <button
                  className="search__file-head"
                  aria-expanded={open}
                  title={f.rel}
                  onClick={() => toggleFold(f.rel)}
                >
                  <span className={open ? 'search__chev search__chev--open' : 'search__chev'} aria-hidden="true">
                    ›
                  </span>
                  <FileIcon name={f.rel.slice(f.rel.lastIndexOf('/') + 1)} />
                  <span className="search__file-name">{`${f.rel} (${countHits(f)})`}</span>
                </button>
                {open &&
                  f.matches.map((m, i) => (
                    <button
                      key={`${m.line}:${i}`}
                      className="search__match"
                      data-testid="search-match"
                      data-line={m.line}
                      onClick={() => {
                        // Las columnas de la línea completa: el texto mostrado puede estar recortado.
                        appStore.openFile(root, f.rel, {
                          line: m.line,
                          ...(m.columns ? { from: m.columns[0], to: m.columns[1] } : {})
                        })
                      }}
                    >
                      <span className="search__line">{m.line}</span>
                      <span className="search__text">
                        {lineSegments(m.text, m.ranges).map((s, j) =>
                          s.hit ? <mark key={j}>{s.text}</mark> : <span key={j}>{s.text}</span>
                        )}
                      </span>
                    </button>
                  ))}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
