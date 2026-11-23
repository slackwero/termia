import { appStore } from './store'

const GIT_POLL_MS = 5000

// Mientras la ventana tiene el foco, la consola a la vista se consulta cada 5 s:
// así aparecen también los commits que se hacen sin pasar por su prompt. Con un
// editor activo no hay consola a la vista: no se consulta ninguna, y al volver a
// la consola se pide su estado fresco.
let timer: ReturnType<typeof setInterval> | null = null
export function startGitPolling(): void {
  if (timer) return
  timer = setInterval(() => {
    const { windowFocused, activeId, activeEditorId, consoles } = appStore.getState()
    if (!windowFocused || !activeId || activeEditorId !== null) return
    if (consoles.find((c) => c.id === activeId)?.project?.inRepo) void appStore.refreshGit(activeId)
  }, GIT_POLL_MS)
}
