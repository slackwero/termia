import { useEffect, useRef } from 'react'

interface ConfirmDialogProps {
  message: string
  confirmLabel: string
  cancelLabel: string
  onConfirm: () => void
  onCancel: () => void
  // Una tercera salida, entre cancelar y confirmar (por ejemplo, "No guardar").
  alt?: { label: string; onClick: () => void }
  // Confirmar puede perder algo (rojo, por omisión) o ser lo esperable (acento).
  confirmKind?: 'danger' | 'primary'
  // Mientras se hace lo confirmado (por ejemplo, guardar), ningún botón ni
  // Escape responde: un segundo clic o la otra salida no deben cruzarse con eso.
  busy?: boolean
}

// Diálogo modal nativo (<dialog>): atrapa el foco y Escape lo cancela.
// El foco arranca en Cancelar, la opción que no pierde nada.
export function ConfirmDialog(p: ConfirmDialogProps): React.JSX.Element {
  const ref = useRef<HTMLDialogElement>(null)
  const cancelRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    if (!dialog.open) dialog.showModal()
    cancelRef.current?.focus()
    return () => {
      if (dialog.open) dialog.close()
    }
  }, [])

  return (
    <dialog
      ref={ref}
      className="confirm"
      aria-busy={p.busy ? true : undefined}
      onCancel={(event) => {
        event.preventDefault()
        if (!p.busy) p.onCancel()
      }}
    >
      <p className="confirm__message">{p.message}</p>
      <div className="confirm__actions">
        <button ref={cancelRef} className="button" disabled={p.busy} onClick={p.onCancel}>
          {p.cancelLabel}
        </button>
        {p.alt && (
          <button className="button" disabled={p.busy} onClick={p.alt.onClick}>
            {p.alt.label}
          </button>
        )}
        <button
          className={p.confirmKind === 'primary' ? 'button button--primary' : 'button button--danger'}
          disabled={p.busy}
          onClick={p.onConfirm}
        >
          {p.confirmLabel}
        </button>
      </div>
    </dialog>
  )
}
