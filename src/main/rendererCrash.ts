// Qué hacer cuando el proceso de la interfaz se cae. Si no, sus consolas
// quedarían huérfanas, el conteo de consolas ocupadas y el número del Dock
// seguirían pegados con datos de una interfaz que ya no existe. La ventana se
// recarga una sola vez cada 10 s, para no entrar en un bucle si se cae al arrancar.
export interface RendererGoneDeps {
  // Guarda la foto de las pestañas antes de cerrar las consolas, mientras Claude
  // todavía corre en ellas: la interfaz recargada vuelve con esa foto.
  saveLayout: () => void
  disposeConsoles: () => void
  resetBusy: () => void
  resetBadge: () => void
  reload: () => void
  now: () => number
}

const RELOAD_EVERY_MS = 10_000

export function createRendererGoneHandler(deps: RendererGoneDeps): (reason: string) => void {
  let lastReload = 0
  return (reason) => {
    if (reason === 'clean-exit') return
    deps.saveLayout()
    deps.disposeConsoles()
    deps.resetBusy()
    deps.resetBadge()
    const now = deps.now()
    if (now - lastReload < RELOAD_EVERY_MS) return
    lastReload = now
    deps.reload()
  }
}
