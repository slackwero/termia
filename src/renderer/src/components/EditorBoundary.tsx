import { Component, type ReactNode } from 'react'

interface EditorBoundaryProps {
  id: string
  active: boolean
  children: ReactNode
}

// Si el editor no se puede cargar (se carga aparte, al abrir el primer archivo)
// o falla al dibujarse, su pestaña lo dice. Sin esto, el error desmontaba toda
// la interfaz y la ventana quedaba en blanco, con las consolas.
export class EditorBoundary extends Component<EditorBoundaryProps, { failed: boolean }> {
  override state = { failed: false }

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true }
  }

  override render(): ReactNode {
    if (!this.state.failed) return this.props.children
    const { id, active } = this.props
    return (
      <div
        className="editor"
        data-testid="editor"
        data-editor-id={id}
        data-state="failed"
        data-active={active ? 'true' : 'false'}
        style={{ display: active ? 'flex' : 'none' }}
      >
        <div className="editor__blocked" data-testid="editor-blocked" role="alert">
          <p>No se pudo cargar el editor.</p>
        </div>
      </div>
    )
  }
}
