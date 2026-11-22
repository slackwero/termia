// Lo mínimo de las notificaciones y la ventana de Electron que usan los avisos de
// Claude Code, para poder probarlo sin Electron.

export interface NotificationLike {
  on(event: 'click' | 'close' | 'failed', listener: () => void): unknown
  show(): void
}

export interface WindowLike {
  isMinimized(): boolean
  restore(): void
  show(): void
  focus(): void
}

const MAX_ALIVE = 20

// Una notificación de Electron que nadie referencia se recolecta como basura: en
// macOS desaparece del Centro de notificaciones y su clic deja de llegar. Se
// guarda viva hasta que el usuario la usa o la cierra, con un tope.
export function retainNotification(alive: Set<NotificationLike>, n: NotificationLike, max = MAX_ALIVE): void {
  alive.add(n)
  const release = (): void => {
    alive.delete(n)
  }
  n.on('click', release)
  n.on('close', release)
  n.on('failed', release)
  while (alive.size > max) {
    const oldest = alive.values().next().value
    if (oldest === undefined) break
    alive.delete(oldest)
  }
}

// Trae la ventana al frente después de un clic en un aviso, aunque esté minimizada.
export function revealWindow(w: WindowLike): void {
  if (w.isMinimized()) w.restore()
  w.show()
  w.focus()
}
