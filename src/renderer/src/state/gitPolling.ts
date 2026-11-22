import { appStore } from './store'

const GIT_POLL_MS = 5000

// Mientras la ventana tiene el foco, la consola activa se consulta cada 5 s: así
// aparecen también los commits que se hacen sin pasar por el prompt de esa consola.
let timer: ReturnType<typeof setInterval> | null = null
export function startGitPolling(): void {
  if (timer) return
  timer = setInterval(() => {
    const { windowFocused, activeId, consoles } = appStore.getState()
    if (!windowFocused || !activeId) return
    if (consoles.find((c) => c.id === activeId)?.project?.inRepo) void appStore.refreshGit(activeId)
  }, GIT_POLL_MS)
}
