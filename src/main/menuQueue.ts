import type { MenuAction } from '../shared/types'

// Las acciones del menú (⌘T, ⌘W…) pueden llegar antes de que la interfaz haya
// colgado su escucha: el mensaje se perdería en silencio. Aquí se guardan hasta
// que la interfaz avisa que ya escucha, y desde entonces pasan directo.
export class MenuQueue {
  private ready = false
  private pending: MenuAction[] = []

  constructor(private readonly deliver: (action: MenuAction) => void) {}

  push(action: MenuAction): void {
    if (this.ready) this.deliver(action)
    else this.pending.push(action)
  }

  // La interfaz ya escucha: vacía lo acumulado, en orden.
  markReady(): void {
    this.ready = true
    const queued = this.pending
    this.pending = []
    for (const a of queued) this.deliver(a)
  }

  // La interfaz se está recargando: vuelve a guardar hasta el próximo aviso.
  reset(): void {
    this.ready = false
  }
}
