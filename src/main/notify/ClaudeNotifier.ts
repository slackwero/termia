import type { ClaudeNoticeRequest } from '../../shared/api'

const PER_CONSOLE_MS = 5_000
const WINDOW_MS = 60_000
const MAX_PER_WINDOW = 6

// Muestra los avisos de Claude Code con un límite: cualquier programa de la
// consola puede imprimir la secuencia que los dispara, y no debe poder llenar la
// pantalla de notificaciones. Lo que pasa del límite se descarta; la pestaña y el
// Dock se actualizan igual.
export class ClaudeNotifier {
  private readonly lastByConsole = new Map<string, number>()
  private recent: number[] = []

  constructor(
    private readonly deps: {
      now: () => number
      show: (n: ClaudeNoticeRequest, onClick: () => void) => void
      activate: (consoleId: string) => void
      // Después de mostrar un aviso: el Dock vuelve a aplicar su número.
      afterShow?: () => void
    }
  ) {}

  // Devuelve false si el límite descartó el aviso.
  notify(n: ClaudeNoticeRequest): boolean {
    const now = this.deps.now()
    const last = this.lastByConsole.get(n.consoleId)
    if (last !== undefined && now - last < PER_CONSOLE_MS) return false
    this.recent = this.recent.filter((t) => now - t < WINDOW_MS)
    if (this.recent.length >= MAX_PER_WINDOW) return false
    this.lastByConsole.set(n.consoleId, now)
    this.recent.push(now)
    this.deps.show(n, () => this.deps.activate(n.consoleId))
    this.deps.afterShow?.()
    return true
  }
}
