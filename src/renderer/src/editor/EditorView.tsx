import { defaultKeymap, history, historyKeymap, indentWithTab, undo } from '@codemirror/commands'
import { bracketMatching } from '@codemirror/language'
import { openSearchPanel, search, searchKeymap } from '@codemirror/search'
import { EditorSelection, EditorState } from '@codemirror/state'
import {
  drawSelection,
  EditorView as CodeMirror,
  highlightActiveLine,
  highlightActiveLineGutter,
  highlightSpecialChars,
  keymap,
  lineNumbers
} from '@codemirror/view'
import { useEffect, useRef, useState } from 'react'
import { splitFormat } from '../../../shared/textFormat'
import { appStore, useAppState, type EditorTab } from '../state/store'
import { languageExtension, languageFor } from './languages'
import { cursorAt, rangeFor } from './position'
import { forgetEditor, provideEditorCommands, registerEditor, setCursor, setDiskHash, type EditorEntry } from './registry'
import { createEditorSession, type EditorSession, type SessionUi } from './session'
import { termiaTheme } from './theme'

type LoadState = 'loading' | 'ok' | 'too-big' | 'binary' | 'missing' | 'unreadable' | 'not-allowed' | 'error'

// Por qué un archivo no se abre para editar. Los que existen en el disco
// ofrecen mostrarlos en el Finder.
// La barra de estado ofrece Deshacer y Buscar con un clic; se los entrega el
// editor al cargarse, para que la interfaz no cargue CodeMirror antes de tiempo.
provideEditorCommands({ undo, openSearch: openSearchPanel })

const BLOCKED: Record<Exclude<LoadState, 'loading' | 'ok'>, { text: string; reveal: boolean }> = {
  'too-big': { text: 'Este archivo pesa más de 2 MB y no se edita en TermIA.', reveal: true },
  binary: { text: 'Este archivo es binario o no es texto UTF-8, y no se edita en TermIA.', reveal: true },
  missing: { text: 'Este archivo ya no existe.', reveal: false },
  unreadable: { text: 'No se pudo leer el archivo.', reveal: true },
  'not-allowed': { text: 'TermIA no puede abrir este archivo: está fuera de las carpetas de las consolas abiertas.', reveal: false },
  error: { text: 'No se pudo leer el archivo.', reveal: false }
}

// Tab no sale del editor (indenta), así que Escape es el camino del teclado
// hasta los botones de los avisos, y Escape en ellos vuelve al editor.
const ALERT_KEYS_TITLE = 'Desde el editor, Escape lleva el foco a los botones de este aviso; Escape otra vez vuelve al editor.'

// ¿El foco está en el panel de herramientas? Abrir un archivo desde el árbol (o
// desde la búsqueda) deja el foco donde estaba, para seguir usando el teclado ahí.
function focusInToolsPanel(): boolean {
  return document.activeElement instanceof Element && document.activeElement.closest('.tools') !== null
}

// Un archivo abierto en una pestaña: el editor se crea una sola vez, al leer el
// archivo, y se oculta mientras la pestaña no está activa, como las consolas.
// Así no se pierden el cursor, la selección, el desplazamiento ni el historial.
export function EditorView({ editor, active }: { editor: EditorTab; active: boolean }): React.JSX.Element {
  const { id, root, rel } = editor
  const hostRef = useRef<HTMLDivElement>(null)
  const viewRef = useRef<CodeMirror | null>(null)
  const revealSeqRef = useRef(0)
  const [load, setLoad] = useState<LoadState>('loading')
  const [ui, setUi] = useState<SessionUi>({ notice: null, outside: null })
  // Cuántos guardados terminaron, bien o no: la señal que esperan las pruebas
  // para saber que un ⌘S ya se resolvió, en vez de esperar un tiempo.
  const [saves, setSaves] = useState(0)
  const sessionRef = useRef<EditorSession | null>(null)
  const reveal = useAppState((s) => (s.editorReveal?.id === id ? s.editorReveal : null))
  // Un aviso (role="alert") que aparece con la pestaña oculta no se anuncia: al
  // volver a ella se monta de nuevo, una sola vez, para que se anuncie.
  const [alertGen, setAlertGen] = useState(0)
  const missedAlert = useRef(false)
  const activeRef = useRef(active)

  useEffect(() => {
    let alive = true
    let unregister = (): void => {}
    let unwatch = (): void => {}
    let session: EditorSession | null = null
    // El primer botón de los avisos, si hay alguno a la vista.
    const focusAlertButton = (): boolean => {
      const button = hostRef.current?.parentElement?.querySelector<HTMLButtonElement>('.editor__banner button, .editor__notice button')
      if (!button) return false
      button.focus()
      return true
    }
    window.termia.files.read(root, rel).then(
      (r) => {
        const host = hostRef.current
        if (!alive || !host) return
        if (r.status !== 'ok') {
          setLoad(r.status)
          return
        }
        const { text, ...format } = splitFormat(r.text)
        const state = EditorState.create({
          doc: text,
          extensions: [
            // Solo \n separa líneas, como en ripgrep: un \r suelto (una barra de
            // progreso en un registro) es parte de su línea y vuelve igual al disco.
            EditorState.lineSeparator.of('\n'),
            // Por eso lo que se pega o se arrastra llega con sus saltos pasados a \n:
            // un CRLF de afuera dejaría \r sueltos. Al guardar, joinFormat pone los del archivo.
            CodeMirror.clipboardInputFilter.of((text) => text.replace(/\r\n?/g, '\n')),
            // Los caracteres invisibles (un \r suelto, un espacio de ancho cero) se ven.
            highlightSpecialChars(),
            lineNumbers(),
            highlightActiveLineGutter(),
            history(),
            drawSelection(),
            EditorState.allowMultipleSelections.of(true),
            bracketMatching(),
            highlightActiveLine(),
            search({ top: true }),
            keymap.of([
              ...defaultKeymap,
              ...historyKeymap,
              ...searchKeymap,
              indentWithTab,
              // Después de los Escape del editor (cerrar la búsqueda, dejar un solo cursor).
              { key: 'Escape', run: () => focusAlertButton() }
            ]),
            languageExtension(languageFor(rel)),
            termiaTheme,
            CodeMirror.updateListener.of((u) => {
              if (u.docChanged) session?.docChanged()
              if (u.docChanged || u.selectionSet) setCursor(id, cursorAt(u.state.doc, u.state.selection.main.head))
            })
          ]
        })
        const view = new CodeMirror({ state, parent: host })
        const entry: EditorEntry = { view, format, diskHash: r.hash, keepMine: false }
        const current = createEditorSession({
          root,
          rel,
          view,
          saved: state.doc,
          entry,
          files: window.termia.files,
          setDiskHash: (hash) => setDiskHash(id, hash),
          setDirty: (dirty) => appStore.setEditorDirty(id, dirty),
          render: setUi
        })
        session = current

        // Cambios de fuera: el archivo cambió o se borró sin pasar por TermIA.
        unwatch = window.termia.files.onChange((e) => {
          if (e.kind === 'file' && e.root === root && e.rel === rel) current.fileChanged(e.hash)
        })

        sessionRef.current = current
        viewRef.current = view
        setCursor(id, cursorAt(state.doc, 0))
        unregister = registerEditor(id, entry, () =>
          current.save().finally(() => {
            if (alive) setSaves((n) => n + 1)
          })
        )
        setLoad('ok')
      },
      () => {
        if (alive) setLoad('error')
      }
    )
    return () => {
      alive = false
      session?.dispose()
      unregister()
      unwatch()
      sessionRef.current = null
      viewRef.current?.destroy()
      viewRef.current = null
      forgetEditor(id)
    }
  }, [id, root, rel])

  // Al volver a la pestaña, el foco va al editor, salvo que el usuario esté en
  // el panel de herramientas. El desplazamiento lo conserva el navegador.
  useEffect(() => {
    const view = viewRef.current
    if (!active || load !== 'ok' || !view) return
    view.requestMeasure()
    if (!focusInToolsPanel()) view.focus()
  }, [active, load])

  // Los avisos cambiaron con la pestaña oculta: quedan sin anunciar. Al volver a
  // ella se vuelven a montar. Cambiar de pestaña sin avisos nuevos no los repite.
  useEffect(() => {
    if (!activeRef.current) missedAlert.current = ui.notice !== null || ui.outside !== null
  }, [ui])
  useEffect(() => {
    activeRef.current = active
    if (active && missedAlert.current) {
      missedAlert.current = false
      setAlertGen((g) => g + 1)
    }
  }, [active])

  // Escape en un aviso vuelve al editor, sin elegir nada.
  const backToEditorOnEscape = (event: React.KeyboardEvent): void => {
    if (event.key !== 'Escape') return
    event.preventDefault()
    viewRef.current?.focus()
  }

  // Un pedido de mostrar una posición (la búsqueda): se selecciona, se trae a
  // la vista y el editor recibe el foco. Cada pedido se aplica una sola vez.
  useEffect(() => {
    const view = viewRef.current
    if (!reveal || load !== 'ok' || !view || reveal.seq <= revealSeqRef.current) return
    revealSeqRef.current = reveal.seq
    const { anchor, head } = rangeFor(view.state.doc, reveal.at)
    view.dispatch({
      selection: EditorSelection.single(anchor, head),
      effects: CodeMirror.scrollIntoView(EditorSelection.range(anchor, head), { y: 'center' })
    })
    view.focus()
  }, [reveal, load])

  const blocked = load === 'ok' || load === 'loading' ? null : BLOCKED[load]
  const { notice, outside } = ui

  return (
    <div
      className="editor"
      data-testid="editor"
      data-editor-id={id}
      data-state={load}
      data-active={active ? 'true' : 'false'}
      data-saves={saves}
      style={{ display: active ? 'flex' : 'none' }}
    >
      {outside && (
        <div
          key={`banner-${alertGen}`}
          className="editor__banner"
          role="alert"
          data-testid="editor-banner"
          data-kind={outside.kind}
          onKeyDown={backToEditorOnEscape}
        >
          {outside.kind === 'changed' ? (
            <>
              <span className="editor__banner-text" title={ALERT_KEYS_TITLE}>
                Este archivo cambió en el disco.
              </span>
              <button
                className="button button--small"
                title="Descarta lo tuyo y muestra lo que hay en el disco"
                onClick={() => {
                  sessionRef.current?.reload()
                  viewRef.current?.focus()
                }}
              >
                Recargar
              </button>
              <button
                className="button button--small"
                title="El próximo ⌘S guarda tu versión"
                onClick={() => {
                  sessionRef.current?.keepMine(outside.hash)
                  viewRef.current?.focus()
                }}
              >
                Mantener el mío
              </button>
            </>
          ) : (
            <span className="editor__banner-text">
              El archivo ya no existe. <span className="editor__banner-hint">⌘S lo vuelve a crear.</span>
            </span>
          )}
        </div>
      )}
      {notice && (
        <div
          key={`notice-${alertGen}`}
          className="editor__notice"
          role="alert"
          data-testid="editor-notice"
          onKeyDown={backToEditorOnEscape}
        >
          <span title={ALERT_KEYS_TITLE}>{notice}</span>
          <button
            className="editor__notice-close"
            aria-label="Cerrar el aviso"
            onClick={() => {
              sessionRef.current?.dismissNotice()
              viewRef.current?.focus()
            }}
          >
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>
      )}
      <div ref={hostRef} className="editor__host" hidden={load !== 'ok'} />
      {blocked && (
        <div className="editor__blocked" data-testid="editor-blocked">
          <p>{blocked.text}</p>
          {blocked.reveal && (
            <button className="button button--small" onClick={() => window.termia.files.reveal(root, rel)}>
              Mostrar en Finder
            </button>
          )}
        </div>
      )}
    </div>
  )
}
