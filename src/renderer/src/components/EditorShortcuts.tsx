import { undo } from '@codemirror/commands'
import { openSearchPanel } from '@codemirror/search'
import { useSyncExternalStore } from 'react'
import { editorsVersion, focusEditor, getEditor, subscribeEditors } from '../editor/registry'
import { appStore, type EditorId } from '../state/store'

interface Shortcut {
  action: 'save' | 'close' | 'search' | 'undo'
  keys: string
  aria: string
  label: string
  // Sin un archivo cargado para editar (cargando, muy grande o binario) solo se puede cerrar.
  needsView: boolean
}

const SHORTCUTS: Shortcut[] = [
  { action: 'save', keys: '⌘S', aria: 'Meta+S', label: 'Guardar', needsView: true },
  { action: 'close', keys: '⌘W', aria: 'Meta+W', label: 'Cerrar', needsView: false },
  { action: 'search', keys: '⌘F', aria: 'Meta+F', label: 'Buscar', needsView: true },
  { action: 'undo', keys: '⌘Z', aria: 'Meta+Z', label: 'Deshacer', needsView: true }
]

// Hace lo mismo que el atajo: Guardar y Cerrar por el mismo camino que el menú,
// Buscar y Deshacer con los comandos de CodeMirror.
function run(action: Shortcut['action'], id: EditorId): void {
  const view = getEditor(id)?.view
  switch (action) {
    case 'save':
      void appStore.saveEditor(id)
      focusEditor(id)
      break
    case 'close':
      appStore.requestCloseEditor(id)
      break
    case 'search':
      if (view) openSearchPanel(view)
      break
    case 'undo':
      if (view) undo(view)
      focusEditor(id)
      break
  }
}

// Los atajos del editor activo en la barra de estado, como el pie de nano.
// Cada uno es un botón que hace lo mismo que el teclado.
export function EditorShortcuts(p: { id: EditorId; dirty: boolean }): React.JSX.Element {
  useSyncExternalStore(subscribeEditors, editorsVersion)
  const loaded = getEditor(p.id) !== undefined
  return (
    <div className="statusbar__shortcuts" data-testid="statusbar-shortcuts">
      {SHORTCUTS.filter((s) => loaded || !s.needsView).map((s) => (
        <button
          key={s.action}
          type="button"
          className="statusbar__shortcut"
          data-testid="statusbar-shortcut"
          data-action={s.action}
          data-pending={s.action === 'save' && p.dirty ? 'true' : undefined}
          aria-keyshortcuts={s.aria}
          title={`${s.label} (${s.keys})`}
          // El clic no le quita al editor el foco ni la selección.
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => run(s.action, p.id)}
        >
          <kbd className="statusbar__key">{s.keys}</kbd>
          {s.label}
        </button>
      ))}
    </div>
  )
}
