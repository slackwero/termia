// El diálogo que pregunta antes de cerrar la ventana o salir de TermIA: lo que
// se perdería son los comandos en curso y los archivos sin guardar.

export interface QuitMessage {
  message: string
  detail: string
  // El primero sale; el segundo cancela.
  buttons: [string, string]
}

export function quitMessage(busy: number, dirty: number): QuitMessage | null {
  if (busy === 0 && dirty === 0) return null
  const parts: string[] = []
  if (busy > 0) parts.push(busy === 1 ? 'Hay 1 comando en curso.' : `Hay ${busy} comandos en curso.`)
  if (dirty > 0) parts.push(dirty === 1 ? '1 archivo sin guardar.' : `${dirty} archivos sin guardar.`)
  return {
    message: parts.join(' '),
    detail: dirty > 0 ? 'Si sales, se pierden los cambios sin guardar.' : '¿Salir igual?',
    buttons: [dirty > 0 ? 'Salir sin guardar' : 'Salir', 'Cancelar']
  }
}
