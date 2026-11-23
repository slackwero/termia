import { defaultKeymap, history, historyKeymap, indentWithTab, isolateHistory } from '@codemirror/commands'
import { bracketMatching } from '@codemirror/language'
import { search, searchKeymap } from '@codemirror/search'
import { EditorSelection, EditorState, Text } from '@codemirror/state'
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
import { MAX_EDIT_BYTES, type FileRead, type FileWrite } from '../../../shared/files'
import { joinFormat, splitFormat } from '../../../shared/textFormat'
import { appStore, useAppState, type EditorTab } from '../state/store'
import { languageExtension, languageFor } from './languages'
import { cursorAt, rangeFor } from './position'
import { decideOnChange, isTabDirty, remapSelection, replacementFor, type OnChangeDecision } from './reload'
import { forgetEditor, registerEditor, setCursor, setDiskHash, type EditorEntry } from './registry'
import { termiaTheme } from './theme'

type LoadState = 'loading' | 'ok' | 'too-big' | 'binary' | 'missing' | 'unreadable' | 'not-allowed' | 'error'

// Por qué un archivo no se abre para editar. Los que existen en el disco
// ofrecen mostrarlos en el Finder.
const BLOCKED: Record<Exclude<LoadState, 'loading' | 'ok'>, { text: string; reveal: boolean }> = {
  'too-big': { text: 'Este archivo pesa más de 2 MB y no se edita en TermIA.', reveal: true },
  binary: { text: 'Este archivo es binario o no es texto UTF-8, y no se edita en TermIA.', reveal: true },
  missing: { text: 'Este archivo ya no existe.', reveal: false },
  unreadable: { text: 'No se pudo leer el archivo.', reveal: true },
  'not-allowed': { text: 'TermIA no puede abrir este archivo: está fuera de las carpetas de las consolas abiertas.', reveal: false },
  error: { text: 'No se pudo leer el archivo.', reveal: false }
}

const SAVE_FAILED = 'No se pudo guardar el archivo.'
const RELOAD_FAILED = 'No se pudo recargar el archivo.'

// Un conflicto no llega aquí: se muestra con el aviso de los cambios de fuera.
function saveFailure(r: Exclude<FileWrite, { status: 'saved' | 'conflict' }>): string {
  switch (r.status) {
    case 'not-allowed':
      return 'No se guardó: TermIA ya no tiene acceso a la carpeta de este archivo.'
    case 'read-only':
      return 'El archivo es de solo lectura.'
    case 'error':
      return SAVE_FAILED
  }
}

// Por qué no se pudo traer al editor lo que hay en el disco.
function reloadFailure(r: Exclude<FileRead, { status: 'ok' | 'missing' }>): string {
  switch (r.status) {
    case 'too-big':
      return 'El archivo cambió en el disco y ahora pesa más de 2 MB: no se recarga en TermIA.'
    case 'binary':
      return 'El archivo cambió en el disco y ya no es texto UTF-8: no se recarga en TermIA.'
    case 'not-allowed':
      return 'No se pudo recargar: TermIA ya no tiene acceso a la carpeta de este archivo.'
    case 'unreadable':
      return RELOAD_FAILED
  }
}

// Un cambio de fuera que el editor no aplicó solo, porque había algo que
// perder: el archivo cambió (con el hash nuevo, el que «Mantener el mío» acepta
// pisar) o se borró.
type Outside = { kind: 'changed'; hash: string } | { kind: 'deleted' }

// Lo que hacen los botones del aviso; los arma el editor al cargar.
interface OutsideActions {
  reload: () => void
  keepMine: (hash: string) => void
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
  const [outside, setOutside] = useState<Outside | null>(null)
  const actionsRef = useRef<OutsideActions | null>(null)
  const reveal = useAppState((s) => (s.editorReveal?.id === id ? s.editorReveal : null))

  useEffect(() => {
    let alive = true
    let unregister = (): void => {}
    let unwatch = (): void => {}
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
              if (u.docChanged) appStore.setEditorDirty(id, isTabDirty(!u.state.doc.eq(saved), entry.diskHash))
              if (u.docChanged || u.selectionSet) setCursor(id, cursorAt(u.state.doc, u.state.selection.main.head))
            })
          ]
        })
        saved = state.doc
        const view = new CodeMirror({ state, parent: host })
        const entry: EditorEntry = { view, format, diskHash: r.hash, keepMine: false }

        // Cambios de fuera: el archivo cambió o se borró sin pasar por TermIA.
        const decide = (hash: string | null): OnChangeDecision =>
          decideOnChange({ dirty: !view.state.doc.eq(saved), keepMine: entry.keepMine, diskHash: entry.diskHash }, { hash })

        // Lo que no es recargar: avisar o, si el disco volvió a lo que el editor
        // conoce, quitar el aviso de un cambio que ya no está.
        const show = (d: Exclude<OnChangeDecision, 'reload'>, hash: string | null): void => {
          if (d === 'banner-deleted') {
            // ⌘S lo vuelve a crear: se escribe esperando que el archivo no exista.
            // Mientras tanto el texto solo vive en el editor: cuenta como sin guardar.
            setDiskHash(id, null)
            appStore.setEditorDirty(id, true)
            setOutside({ kind: 'deleted' })
          } else if (d === 'banner-changed' && hash !== null) {
            setOutside({ kind: 'changed', hash })
          } else if (d === 'ignore') {
            setOutside((o) => (o?.kind === 'changed' ? null : o))
          }
        }

        const save = async (): Promise<boolean> => {
          const doc = view.state.doc
          // Sin cambios no se escribe: un archivo que no se tocó nunca se reescribe.
          // Salvo con «Mantener el mío» o con el archivo borrado: ahí ⌘S escribe
          // lo que muestra el editor, aunque sea lo último que se leyó.
          if (doc.eq(saved) && !entry.keepMine && entry.diskHash !== null) return true
          const out = joinFormat(doc.toString(), entry.format)
          if (new TextEncoder().encode(out).length > MAX_EDIT_BYTES) {
            if (alive) setNotice('No se guardó: el archivo pasaría de 2 MB, lo máximo que se edita en TermIA.')
            return false
          }
          let result: FileWrite
          try {
            // Se escribe solo si el disco sigue con lo que el editor conoce. Con
            // «Mantener el mío», diskHash es el del cambio de fuera que se acepta
            // pisar; con el archivo borrado es null: se escribe solo si sigue sin existir.
            result = await window.termia.files.write(root, rel, out, entry.diskHash)
          } catch {
            if (alive) setNotice(SAVE_FAILED)
            return false
          }
          if (result.status === 'conflict') {
            // El disco cambió y el aviso todavía no llegaba: no se pisa, se avisa.
            if (alive) show(result.diskHash === null ? 'banner-deleted' : 'banner-changed', result.diskHash)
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
            setOutside(null)
          }
          return true
        }

        // Pone en el editor lo que hay en el disco. Solo cambia lo distinto, así
        // el desplazamiento no se mueve, y el cursor queda en la misma línea y
        // columna. Es un paso propio del historial: ⌘Z lo deshace.
        const applyDisk = (raw: string, hash: string): void => {
          const { text, ...format } = splitFormat(raw)
          const old = view.state.doc.toString()
          // Antes del cambio, para que la pestaña no se marque sucia ni por un momento.
          saved = Text.of(text.split('\n'))
          view.dispatch({
            changes: replacementFor(old, text),
            selection: remapSelection(old, text, view.state.selection),
            annotations: isolateHistory.of('full')
          })
          entry.format = format
          entry.keepMine = false
          setDiskHash(id, hash)
          appStore.setEditorDirty(id, !view.state.doc.eq(saved))
          setOutside(null)
        }

        // Lee el disco y lo trae al editor. Con `discard` (el botón Recargar) lo
        // del editor se descarta; si no, se vuelve a decidir con lo leído, porque
        // mientras se leía el usuario pudo escribir. Manda la lectura más nueva.
        let reading = 0
        let readInFlight = false
        let discardPending = false
        const reloadFromDisk = async (discard: boolean): Promise<void> => {
          const n = ++reading
          readInFlight = true
          if (discard) discardPending = true
          let r: FileRead | null
          try {
            r = await window.termia.files.read(root, rel)
          } catch {
            r = null
          }
          if (!alive || n !== reading) return
          readInFlight = false
          const force = discardPending
          discardPending = false
          if (r === null) {
            setNotice(RELOAD_FAILED)
          } else if (r.status === 'missing') {
            show('banner-deleted', null)
          } else if (r.status !== 'ok') {
            setNotice(reloadFailure(r))
          } else {
            const d = force ? 'reload' : decide(r.hash)
            if (d === 'reload') applyDisk(r.text, r.hash)
            else show(d, r.hash)
          }
        }

        unwatch = window.termia.files.onChange((e) => {
          if (!alive || e.kind !== 'file' || e.root !== root || e.rel !== rel) return
          const d = decide(e.hash)
          // Con una lectura en curso se vuelve a leer, para no quedarse con una
          // versión anterior a este cambio: decide lo que se lea.
          if (d === 'reload' || readInFlight) void reloadFromDisk(false)
          else show(d, e.hash)
        })

        actionsRef.current = {
          reload: () => {
            void reloadFromDisk(true)
            view.focus()
          },
          // El próximo ⌘S guarda la versión del editor encima de esta del disco.
          keepMine: (hash) => {
            entry.keepMine = true
            setDiskHash(id, hash)
            setOutside(null)
            view.focus()
          }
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
      unwatch()
      actionsRef.current = null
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
      {outside && (
        <div className="editor__banner" role="alert" data-testid="editor-banner" data-kind={outside.kind}>
          {outside.kind === 'changed' ? (
            <>
              <span className="editor__banner-text">Este archivo cambió en el disco.</span>
              <button
                className="button button--small"
                title="Descarta lo tuyo y muestra lo que hay en el disco"
                onClick={() => actionsRef.current?.reload()}
              >
                Recargar
              </button>
              <button
                className="button button--small"
                title="El próximo ⌘S guarda tu versión"
                onClick={() => actionsRef.current?.keepMine(outside.hash)}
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
