import { useSyncExternalStore } from 'react'
import type { GitlabOverview, PipelineReveal } from '../../../shared/gitlab'
import { anyActive } from '../components/gitlab/gitlabFormat'
import { startPolling } from './polling'

const TICK_MS = 15_000
const IDLE_MS = 60_000

interface ActivityState {
  overview: GitlabOverview | null
  refreshing: boolean
  // El pipeline que se pidió mostrar desplegado: clic en un aviso o en la barra de estado.
  reveal: PipelineReveal | null
  // Lo que respondió el último «Seguir repo de GitLab…» que no se pudo hacer.
  followMessage: string | null
}

// Lo que se mueve en GitLab, compartido por la vista y la barra de estado. Se
// consulta cada 15 s si algún pipeline a la vista no terminó y cada 60 s si no,
// solo con la ventana enfocada; el proceso principal vigila aparte para avisar.
let state: ActivityState = { overview: null, refreshing: false, reveal: null, followMessage: null }
const listeners = new Set<() => void>()
let subscribers = 0
let stop: (() => void) | null = null
let lastLoad = 0
let seq = 0

function set(next: Partial<ActivityState>): void {
  state = { ...state, ...next }
  for (const l of listeners) l()
}

export function refreshGitlab(opts: { fresh?: boolean; expand?: string[]; regroup?: boolean } = {}): void {
  const mine = ++seq
  lastLoad = Date.now()
  if (opts.fresh || opts.expand) set({ refreshing: true })
  window.termia.gitlab
    .overview(opts)
    .then((overview) => mine === seq && set({ overview }))
    .catch(() => mine === seq && set({ overview: { status: 'error', user: null, via: null, canConnect: false, message: 'No se pudo consultar GitLab' } }))
    .finally(() => mine === seq && set({ refreshing: false }))
}

function tick(): void {
  if (!anyActive(state.overview) && Date.now() - lastLoad < IDLE_MS - 1000) return
  refreshGitlab()
}

// Para la conexión: al terminar de conectar llega el resumen nuevo.
export function setGitlabOverview(overview: GitlabOverview): void {
  seq++
  lastLoad = Date.now()
  set({ overview, refreshing: false })
}

export function setGitlabReveal(reveal: ActivityState['reveal']): void {
  set({ reveal })
}

// Sigue un clon en la carpeta de la consola (el selector de carpetas lo abre el proceso principal).
export async function followRepo(consoleId: string): Promise<void> {
  set({ followMessage: null })
  const r = await window.termia.gitlab.follow(consoleId).catch(() => ({ ok: false, message: 'No se pudo seguir el repo' }))
  if (r.ok) refreshGitlab({ fresh: true })
  else if (r.message) set({ followMessage: r.message })
}

export async function hideRepo(folder: string, projectPath: string): Promise<void> {
  try {
    await window.termia.gitlab.hide(folder, projectPath)
  } catch {
    // La carpeta ya no está en el resumen: la próxima vuelta lo pone al día.
  }
  refreshGitlab({ fresh: true })
}

export function clearFollowMessage(): void {
  set({ followMessage: null })
}

function subscribe(l: () => void): () => void {
  listeners.add(l)
  return () => listeners.delete(l)
}

// La vista y la barra de estado se suscriben; el sondeo corre mientras haya alguien.
export function useGitlabActivity(): ActivityState {
  return useSyncExternalStore(subscribe, () => state)
}

export function retainGitlabPolling(): () => void {
  subscribers++
  if (subscribers === 1) {
    lastLoad = 0
    stop = startPolling(tick, TICK_MS)
  }
  let released = false
  return () => {
    if (released) return
    released = true
    subscribers--
    if (subscribers === 0) {
      stop?.()
      stop = null
    }
  }
}
