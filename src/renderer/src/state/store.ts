import { useSyncExternalStore } from 'react'
import type { ConsoleId } from '../../../shared/types'

export interface ConsoleEntry {
  id: ConsoleId
  shellName: string
}

export interface AppState {
  consoles: ConsoleEntry[]
  activeId: ConsoleId | null
  sidebarVisible: boolean
}

let state: AppState = { consoles: [], activeId: null, sidebarVisible: true }
const listeners = new Set<() => void>()

function setState(next: Partial<AppState>): void {
  state = { ...state, ...next }
  for (const listener of listeners) listener()
}

export const appStore = {
  getState: (): AppState => state,

  subscribe(listener: () => void): () => void {
    listeners.add(listener)
    return () => {
      listeners.delete(listener)
    }
  },

  async addConsole(cwd?: string): Promise<void> {
    const { id, shellName } = await window.termia.pty.spawn({ cols: 80, rows: 24, ...(cwd ? { cwd } : {}) })
    setState({ consoles: [...state.consoles, { id, shellName }], activeId: id })
  },

  // Cierra la consola: SIGHUP a su shell y fuera la pestaña.
  closeConsole(id: ConsoleId): void {
    window.termia.pty.kill(id)
    appStore.removeConsole(id)
  },

  // Saca la pestaña. Sin pestañas, se cierra la ventana y con ella la app.
  removeConsole(id: ConsoleId): void {
    const index = state.consoles.findIndex((c) => c.id === id)
    if (index === -1) return
    const consoles = state.consoles.filter((c) => c.id !== id)
    let activeId = state.activeId
    if (activeId === id) activeId = consoles[Math.min(index, consoles.length - 1)]?.id ?? null
    setState({ consoles, activeId })
    if (consoles.length === 0) window.termia.app.closeWindow()
  },

  activate(id: ConsoleId): void {
    if (state.consoles.some((c) => c.id === id)) setState({ activeId: id })
  },

  activateIndex(index: number): void {
    const target = state.consoles[index]
    if (target) setState({ activeId: target.id })
  },

  activateRelative(step: number): void {
    const count = state.consoles.length
    if (count === 0) return
    const index = state.consoles.findIndex((c) => c.id === state.activeId)
    const target = state.consoles[(index + step + count) % count]
    if (target) setState({ activeId: target.id })
  },

  toggleSidebar(): void {
    setState({ sidebarVisible: !state.sidebarVisible })
  }
}

// El selector debe devolver una parte del estado, no un objeto nuevo.
export function useAppState<T>(selector: (s: AppState) => T): T {
  return useSyncExternalStore(appStore.subscribe, () => selector(appStore.getState()))
}
