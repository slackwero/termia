import { useEffect, useRef } from 'react'
import { appStore, type EditorTab } from '../state/store'
import { FileIcon } from './tools/fileIcons'

// La pestaña de un archivo abierto en el editor: ícono y nombre del archivo,
// la ruta relativa al proyecto al pasar el mouse y el color del proyecto, como
// las consolas.
export function EditorTabLabel({ editor, active, color }: { editor: EditorTab; active: boolean; color: string }): React.JSX.Element {
  const ref = useRef<HTMLDivElement>(null)
  const name = editor.rel.split('/').pop() || editor.rel

  // Si las pestañas no caben, la activa se trae a la vista.
  useEffect(() => {
    if (active) ref.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [active])

  return (
    <div
      ref={ref}
      className={active ? 'tab tab--editor tab--active' : 'tab tab--editor'}
      data-testid="tab"
      data-kind="editor"
      data-active={active ? 'true' : 'false'}
      style={{ borderTopColor: active ? color : 'transparent' }}
    >
      <button
        className="tab__label"
        title={editor.rel}
        aria-current={active ? 'true' : undefined}
        onClick={() => appStore.activateEditor(editor.id)}
      >
        <span className="tab__color" style={{ background: color }} aria-hidden="true" />
        <FileIcon name={name} />
        <span className="tab__file">{name}</span>
      </button>
      <button className="tab__close" aria-label={`Cerrar ${name}`} onClick={() => appStore.requestCloseEditor(editor.id)}>
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
          <path d="M6 6l12 12M18 6L6 18" />
        </svg>
      </button>
    </div>
  )
}
