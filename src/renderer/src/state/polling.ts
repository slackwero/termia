import { appStore } from './store'

// Sondeo de una vista visible: carga al empezar, repite cada `ms` solo mientras la
// ventana tiene el foco y refresca una vez al recuperarlo. Devuelve cómo pararlo.
export function startPolling(load: () => void, ms: number): () => void {
  let timer: ReturnType<typeof setInterval> | null = null
  let focused = appStore.getState().windowFocused
  const arm = (): void => {
    if (!timer && focused) timer = setInterval(load, ms)
  }
  const disarm = (): void => {
    if (timer) clearInterval(timer)
    timer = null
  }
  load()
  arm()
  const unsubscribe = appStore.subscribe(() => {
    const now = appStore.getState().windowFocused
    if (now === focused) return
    focused = now
    if (now) {
      load()
      arm()
    } else disarm()
  })
  return () => {
    disarm()
    unsubscribe()
  }
}
