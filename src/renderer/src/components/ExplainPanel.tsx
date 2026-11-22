import { useEffect } from 'react'
import { dialogOpen } from '../state/dialogs'
import { appStore, useAppState } from '../state/store'
import { getTerminal } from '../terminal/registry'

// El panel con la explicación de Claude, sobre la barra de estado de la consola
// activa. Todo el texto entra como hijo de texto de React: nunca como HTML.
export function ExplainPanel(): React.JSX.Element | null {
  const explain = useAppState((s) => s.explain)
  const activeId = useAppState((s) => s.activeId)
  const activeEditorId = useAppState((s) => s.activeEditorId)
  // Solo sobre su consola, y solo si es la pestaña activa (no con un editor delante).
  const visible = explain !== null && explain.consoleId === activeId && activeEditorId === null

  // Escape cierra el panel aunque el foco esté en la terminal: se atiende en la
  // fase de captura para que la terminal no reciba esa tecla.
  useEffect(() => {
    if (!visible) return
    const onKey = (event: KeyboardEvent): void => {
      // Con un diálogo encima, ese Escape es del diálogo.
      if (event.key !== 'Escape' || dialogOpen()) return
      event.preventDefault()
      event.stopPropagation()
      appStore.closeExplain()
      getTerminal(appStore.getState().activeId)?.focus()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [visible])

  if (!explain || !visible) return null
  const running = explain.status === 'running'
  return (
    <section className="explain" data-testid="explain-panel" aria-label="Explicación de Claude">
      <header className="explain__header">
        <strong className="explain__title">Claude explica</strong>
        <code className="explain__command" title={explain.commandLine}>
          {explain.commandLine || '(comando desconocido)'}
        </code>
        <span className="statusbar__spacer" />
        {running && (
          <button className="button button--small" onClick={() => appStore.cancelExplain()}>
            Cancelar
          </button>
        )}
        {explain.status === 'done' && (
          <button className="button button--small" onClick={() => window.termia.app.copyText(explain.text)}>
            Copiar
          </button>
        )}
        <button
          className="button button--small button--ghost"
          onClick={() => {
            appStore.closeExplain()
            getTerminal(activeId)?.focus()
          }}
        >
          Cerrar
        </button>
      </header>
      <div className={explain.status === 'error' ? 'explain__body explain__body--error' : 'explain__body'} data-testid="explain-text">
        {running ? 'Claude está mirando el error…' : explain.text}
      </div>
    </section>
  )
}
