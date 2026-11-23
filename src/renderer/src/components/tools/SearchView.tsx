import { useEffect, useRef, useState } from 'react'
import { setSearchQuery, toggleSearchCase, toggleSearchRegex, useSearchInput } from '../../state/searchState'
import { appStore } from '../../state/store'
import { FileIcon } from './fileIcons'
import { countHits, searchNotes } from './searchNotes'
import { lineSegments } from './searchSegments'
import {
  clickColumns,
  foldedIn,
  messageFor,
  runSearch,
  shouldApplyFocus,
  toggleFolded,
  visibleResult,
  type ErrorStatus,
  type Folded,
  type SearchOutcome
} from './searchFlow'

let searchSeq = 0
// El último pedido de foco ya atendido (o descartado por viejo).
let focusedSeq = 0

// La búsqueda global del proyecto del panel: busca mientras se escribe, cancela
// la anterior y agrupa los resultados por archivo.
export function SearchView({ root }: { root: string }): React.JSX.Element {
  const input = useSearchInput()
  const { query, caseSensitive, regex, focusSeq } = input
  // El último resultado con la raíz con la que se pidió: solo se pinta si es la actual.
  const [outcome, setOutcome] = useState<SearchOutcome | null>(null)
  const [pending, setPending] = useState(false)
  // Los archivos plegados de este proyecto: se conservan entre búsquedas.
  const [foldedState, setFolded] = useState<Folded | null>(null)
  const fieldRef = useRef<HTMLInputElement>(null)

  // Solo un pedido nuevo y reciente (⇧⌘F) mueve el foco: abrir la pestaña o volver a
  // ella no le quita el foco a lo que lo tenía, ni un pedido viejo que nadie atendió.
  useEffect(() => {
    if (focusSeq === focusedSeq) return
    const apply = shouldApplyFocus(input, focusedSeq, Date.now())
    focusedSeq = focusSeq
    if (!apply) return
    fieldRef.current?.focus()
    fieldRef.current?.select()
  }, [focusSeq, input])

  useEffect(() => {
    if (query === '') {
      setOutcome(null)
      setPending(false)
      return
    }
    setPending(true)
    return runSearch(
      window.termia.search,
      { root, query, caseSensitive, regex },
      {
        onResult: (r, result) => {
          setOutcome({ root: r, result })
          setPending(false)
        },
        onSettled: () => setPending(false)
      },
      () => `search-${++searchSeq}`
    )
  }, [root, query, caseSensitive, regex])

  const result = visibleResult(outcome, root)
  const folded = foldedIn(foldedState, root)
  const notes = result?.status === 'ok' ? searchNotes(result) : null

  const toggleFold = (rel: string): void => setFolded((prev) => toggleFolded(prev, root, rel))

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
        {/* Flota sobre el borde de la barra: aparecer y desaparecer con cada tecla no mueve los resultados. */}
        {pending && (
          <p className="search__pending" data-testid="search-pending" role="status">
            Buscando…
          </p>
        )}
      </div>
      {result !== null && result.status !== 'ok' && (
        <p className="search__note search__note--error" data-testid="search-error" role="alert">
          {messageFor(result.status as ErrorStatus)}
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
                      onClick={(e) => {
                        // La coincidencia en que se hizo clic (o la primera de la línea), con
                        // las columnas de la línea completa: el texto mostrado puede estar recortado.
                        const hit = (e.target as HTMLElement).closest('mark')?.getAttribute('data-range')
                        const cols = clickColumns(m, hit === null || hit === undefined ? undefined : Number(hit))
                        appStore.openFile(root, f.rel, { line: m.line, ...(cols ? { from: cols[0], to: cols[1] } : {}) })
                      }}
                    >
                      <span className="search__line">{m.line}</span>
                      <span className="search__text">
                        {lineSegments(m.text, m.ranges).map((s, j) =>
                          s.hit ? (
                            <mark key={j} data-range={s.range}>
                              {s.text}
                            </mark>
                          ) : <span key={j}>{s.text}</span>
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
