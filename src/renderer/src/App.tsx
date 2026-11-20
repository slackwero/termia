import { useEffect } from 'react'
import type { MenuAction } from '../../shared/types'
import { TabStrip } from './components/TabStrip'
import { appStore, useAppState } from './state/store'
import { getTerminal, startPtyRouting } from './terminal/registry'
import { TerminalView } from './terminal/TerminalView'

let bootstrapped = false

function handleMenu(action: MenuAction): void {
  const { activeId } = appStore.getState()
  switch (action.type) {
    case 'newConsole':
      void appStore.addConsole()
      break
    case 'closeConsole':
      if (activeId) appStore.closeConsole(activeId)
      break
    case 'goToTab':
      appStore.activateIndex(action.index)
      break
    case 'prevTab':
      appStore.activateRelative(-1)
      break
    case 'nextTab':
      appStore.activateRelative(1)
      break
    case 'clear':
      getTerminal(activeId)?.clear()
      break
    case 'toggleSidebar':
      appStore.toggleSidebar()
      break
  }
}

export function App(): React.JSX.Element {
  const consoles = useAppState((s) => s.consoles)
  const activeId = useAppState((s) => s.activeId)
  const sidebarVisible = useAppState((s) => s.sidebarVisible)

  useEffect(() => {
    startPtyRouting((id) => appStore.removeConsole(id))
    const offMenu = window.termia.onMenu(handleMenu)
    if (!bootstrapped) {
      bootstrapped = true
      void appStore.addConsole()
    }
    return offMenu
  }, [])

  return (
    <div className="app">
      <header className="topbar">
        <span className="brand">
          Term<span className="brand__ia">IA</span>
        </span>
      </header>
      <div className="workspace">
        {sidebarVisible && <aside className="sidebar" data-testid="sidebar" aria-label="Barra lateral" />}
        <main className="main">
          <TabStrip />
          <div className="terminals">
            {consoles.map((c) => (
              <TerminalView key={c.id} id={c.id} active={c.id === activeId} />
            ))}
          </div>
        </main>
      </div>
    </div>
  )
}
