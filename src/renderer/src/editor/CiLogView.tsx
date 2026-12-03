import { search, searchKeymap } from '@codemirror/search'
import { EditorSelection, EditorState } from '@codemirror/state'
import { drawSelection, EditorView as CodeMirror, highlightSpecialChars, keymap, lineNumbers } from '@codemirror/view'
import { useEffect, useRef } from 'react'
import type { EditorTab } from '../state/store'
import { termiaTheme } from './theme'

// El log de un job de GitLab, de solo lectura: el mismo CodeMirror y el mismo
// tema que los archivos, con ⌘F para buscar. El cursor queda al final, donde
// suele estar la falla. Como las consolas, se oculta sin desmontarse.
export function CiLogView({ editor, active }: { editor: EditorTab; active: boolean }): React.JSX.Element {
  const hostRef = useRef<HTMLDivElement>(null)
  const viewRef = useRef<CodeMirror | null>(null)
  const text = editor.log?.text ?? null
  const error = editor.log?.error ?? null

  useEffect(() => {
    const host = hostRef.current
    if (!host || text === null) return
    const state = EditorState.create({
      doc: text,
      selection: EditorSelection.cursor(text.length),
      extensions: [
        EditorState.lineSeparator.of('\n'),
        EditorState.readOnly.of(true),
        CodeMirror.editable.of(false),
        highlightSpecialChars(),
        lineNumbers(),
        drawSelection(),
        search({ top: true }),
        keymap.of(searchKeymap),
        termiaTheme,
        CodeMirror.contentAttributes.of({ 'aria-label': `Log de ${editor.rel}`, tabindex: '0' })
      ]
    })
    const view = new CodeMirror({ state, parent: host })
    viewRef.current = view
    view.dispatch({ effects: CodeMirror.scrollIntoView(text.length, { y: 'end' }) })
    return () => {
      view.destroy()
      viewRef.current = null
    }
  }, [text, editor.rel])

  useEffect(() => {
    if (active) viewRef.current?.focus()
  }, [active, text])

  return (
    <div
      className="editor editor--log"
      data-testid="ci-log"
      data-editor-id={editor.id}
      data-state={error ? 'error' : text === null ? 'loading' : 'ok'}
      data-active={active ? 'true' : 'false'}
      style={{ display: active ? 'flex' : 'none' }}
    >
      <div className="editor__log-header">
        <span>Solo el final del log, sin secretos. Solo lectura.</span>
        {editor.log?.url && (
          <button className="gitlab__link" onClick={() => window.termia.openExternal(editor.log!.url!)}>
            Abrir en GitLab
          </button>
        )}
      </div>
      {error && (
        <div className="editor__notice" role="alert">
          <span>{error}</span>
        </div>
      )}
      {text === null && !error && <p className="editor__log-loading">Bajando el log…</p>}
      <div className="editor__host" ref={hostRef} />
    </div>
  )
}
