import { useSyncExternalStore } from 'react'
import type { GitlabOverview } from '../../../shared/gitlab'

const CANCELED = 'Se canceló la conexión'

interface ConnectionState {
  connecting: boolean
  error: string | null
}

// La conexión con GitLab sigue en el proceso principal aunque la vista se cierre:
// este estado vive fuera del componente para que, al volver, el aviso de
// "Autoriza a TermIA…" y su botón Cancelar sigan ahí.
let state: ConnectionState = { connecting: false, error: null }
let canceled = false
let sink: ((o: GitlabOverview) => void) | null = null
const listeners = new Set<() => void>()

function set(next: ConnectionState): void {
  state = next
  for (const l of listeners) l()
}

const subscribe = (l: () => void): (() => void) => {
  listeners.add(l)
  return () => listeners.delete(l)
}

export function useGitlabConnection(): ConnectionState {
  return useSyncExternalStore(subscribe, () => state)
}

// La vista abierta se registra para recibir el resumen cuando la conexión termina.
export function setConnectionSink(fn: ((o: GitlabOverview) => void) | null): void {
  sink = fn
}

export function setConnectionError(error: string | null): void {
  set({ ...state, error })
}

export function startConnect(): void {
  canceled = false
  set({ connecting: true, error: null })
  window.termia.gitlab
    .connect()
    .then((r) => {
      if (r.ok) {
        sink?.(r.overview)
        set({ connecting: false, error: null })
      } else set({ connecting: false, error: canceled && r.message === CANCELED ? null : r.message })
    })
    .catch(() => set({ connecting: false, error: 'No se pudo conectar con GitLab' }))
}

export function cancelConnect(): void {
  canceled = true
  window.termia.gitlab.cancelConnect()
}
