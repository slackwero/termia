import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands'
import { bracketMatching } from '@codemirror/language'
import { search, searchKeymap } from '@codemirror/search'
import { EditorSelection, EditorState, type Text } from '@codemirror/state'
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
import { MAX_EDIT_BYTES, type FileWrite } from '../../../shared/files'
import { joinFormat, splitFormat } from '../../../shared/textFormat'
import { appStore, useAppState, type EditorTab } from '../state/store'
import { languageExtension, languageFor } from './languages'
import { cursorAt, rangeFor } from './position'
import { forgetEditor, registerEditor, setCursor, setDiskHash, type EditorEntry } from './registry'
import { termiaTheme } from './theme'

type LoadState = 'loading' | 'ok' | 'too-big' | 'binary' | 'missing' | 'not-allowed' | 'error'

// Por qué un archivo no se abre para editar. Los que existen en el disco
// ofrecen mostrarlos en el Finder.
const BLOCKED: Record<Exclude<LoadState, 'loading' | 'ok'>, { text: string; reveal: boolean }> = {
  'too-big': { text: 'Este archivo pesa más de 2 MB y no se edita en TermIA.', reveal: true },
  binary: { text: 'Este archivo es binario o no es texto UTF-8, y no se edita en TermIA.', reveal: true },
  missing: { text: 'Este archivo ya no existe.', reveal: false },
  'not-allowed': { text: 'TermIA no puede abrir este archivo: está fuera de las carpetas de las consolas abiertas.', reveal: false },
  error: { text: 'No se pudo leer el archivo.', reveal: false }
}

const SAVE_FAILED = 'No se pudo guardar el archivo.'

function saveFailure(r: Exclude<FileWrite, { status: 'saved' }>): string {
  switch (r.status) {
    case 'conflict':
      return 'No se guardó: el archivo cambió en el disco desde que se abrió.'
    case 'not-allowed':
      return 'No se guardó: TermIA ya no tiene acceso a la carpeta de este archivo.'
    case 'error':
      return SAVE_FAILED
  }
}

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
  const [notice, setNotice] = useState<string | null>(null)
  const reveal = useAppState((s) => (s.editorReveal?.id === id ? s.editorReveal : null))

  useEffect(() => {
    let alive = true
    let unregister = (): void => {}
    window.termia.files.read(root, rel).then(
      (r) => {
        const host = hostRef.current
        if (!alive || !host) return
        if (r.status !== 'ok') {
          setLoad(r.status)
          return
        }
        const { text, ...format } = splitFormat(r.text)
        // El texto que está en el disco: si el editor tiene otro, hay cambios sin guardar.
        let saved: Text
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
            keymap.of([...defaultKeymap, ...historyKeymap, ...searchKeymap, indentWithTab]),
            languageExtension(languageFor(rel)),
            termiaTheme,
            CodeMirror.updateListener.of((u) => {
              if (u.docChanged) appStore.setEditorDirty(id, !u.state.doc.eq(saved))
              if (u.docChanged || u.selectionSet) setCursor(id, cursorAt(u.state.doc, u.state.selection.main.head))
            })
          ]
        })
        saved = state.doc
        const view = new CodeMirror({ state, parent: host })
        const entry: EditorEntry = { view, format, diskHash: r.hash, keepMine: false }

        const save = async (): Promise<boolean> => {
          const doc = view.state.doc
          // Sin cambios no se escribe: un archivo que no se tocó nunca se reescribe.
          if (doc.eq(saved)) return true
          const out = joinFormat(doc.toString(), entry.format)
          if (new TextEncoder().encode(out).length > MAX_EDIT_BYTES) {
            if (alive) setNotice('No se guardó: el archivo pasaría de 2 MB, lo máximo que se edita en TermIA.')
            return false
          }
          let result: FileWrite
          try {
            // Se escribe solo si el disco sigue con lo que el editor conoce. Con
            // «Mantener el mío», diskHash es el del cambio de fuera que se acepta pisar.
            result = await window.termia.files.write(root, rel, out, entry.diskHash)
          } catch {
            if (alive) setNotice(SAVE_FAILED)
            return false
          }
          if (result.status !== 'saved') {
            if (alive) setNotice(saveFailure(result))
            return false
          }
          saved = doc
          entry.keepMine = false
          setDiskHash(id, result.hash)
          if (alive) {
            // Lo escrito mientras se guardaba sigue sin guardar.
            appStore.setEditorDirty(id, !view.state.doc.eq(doc))
            setNotice(null)
          }
          return true
        }

        viewRef.current = view
        setCursor(id, cursorAt(state.doc, 0))
        unregister = registerEditor(id, entry, save)
        setLoad('ok')
      },
      () => {
        if (alive) setLoad('error')
      }
    )
    return () => {
      alive = false
      unregister()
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

  return (
    <div
      className="editor"
      data-testid="editor"
      data-editor-id={id}
      data-state={load}
      data-active={active ? 'true' : 'false'}
      style={{ display: active ? 'flex' : 'none' }}
    >
      {notice && (
        <div className="editor__notice" role="alert" data-testid="editor-notice">
          <span>{notice}</span>
          <button className="editor__notice-close" aria-label="Cerrar el aviso" onClick={() => setNotice(null)}>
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
