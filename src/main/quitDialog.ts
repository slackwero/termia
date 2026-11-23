// El diálogo que pregunta antes de cerrar la ventana o salir de TermIA: lo que
// se perdería son los comandos en curso y los archivos sin guardar.

export interface QuitMessage {
  message: string
  detail: string
  // El primero sale; el segundo cancela.
  buttons: [string, string]
}

// El detalle dice lo que se pierde al salir: con comandos y archivos, las dos cosas.
function detailFor(busy: number, dirty: number): string {
  if (dirty === 0) return '¿Salir igual?'
  if (busy === 0) return 'Si sales, se pierden los cambios sin guardar.'
  return 'Si sales, se cortan los comandos en curso y se pierden los cambios sin guardar.'
}

export function quitMessage(busy: number, dirty: number): QuitMessage | null {
  if (busy === 0 && dirty === 0) return null
  const parts: string[] = []
  if (busy > 0) parts.push(busy === 1 ? 'Hay 1 comando en curso.' : `Hay ${busy} comandos en curso.`)
  if (dirty > 0) parts.push(dirty === 1 ? '1 archivo sin guardar.' : `${dirty} archivos sin guardar.`)
  return {
    message: parts.join(' '),
    detail: detailFor(busy, dirty),
    buttons: [dirty > 0 ? 'Salir sin guardar' : 'Salir', 'Cancelar']
  }
}
