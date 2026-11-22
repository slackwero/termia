import { useEffect } from 'react'
import { composeTabName } from '../../shared/naming'
import type { MenuAction } from '../../shared/types'
import { ActivityBar } from './components/ActivityBar'
import { ConfirmDialog } from './components/ConfirmDialog'
import { RoutesView } from './components/routes/RoutesView'
import { TabStrip } from './components/TabStrip'
import { TopBar } from './components/TopBar'
import { appStore, startProcessPolling, useAppState } from './state/store'
import { getTerminal, startPtyRouting } from './terminal/registry'
import { TerminalView } from './terminal/TerminalView'

let bootstrapped = false

function handleMenu(action: MenuAction): void {
  const { activeId } = appStore.getState()
  switch (action.type) {
    case 'newConsole':
      void appStore.addConsoleNextToActive()
      break
    case 'closeConsole':
      if (activeId) void appStore.requestClose(activeId)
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

function CloseConfirmation(): React.JSX.Element | null {
  const confirmCloseId = useAppState((s) => s.confirmCloseId)
  const consoles = useAppState((s) => s.consoles)
  const c = consoles.find((x) => x.id === confirmCloseId)
  if (!c) return null
  const name = composeTabName({
    project: c.project?.name ?? null,
    phase: c.phase,
    commandLine: c.commandLine,
    shellName: c.shellName,
    processName: c.processName,
    manualName: c.manualName,
    claudeTitle: c.claude?.title ?? null
  }).full
  return (
    <ConfirmDialog
      message={`Hay un comando en curso en «${name}». ¿Cerrar igual?`}
      confirmLabel="Cerrar"
      cancelLabel="Cancelar"
      onConfirm={() => appStore.confirmClose()}
      onCancel={() => {
        appStore.cancelClose()
        getTerminal(c.id)?.focus()
      }}
    />
  )
}

// Aviso cuando una consola no se pudo abrir, con la razón y para reintentar.
function SpawnError(): React.JSX.Element | null {
  const spawnError = useAppState((s) => s.spawnError)
  if (!spawnError) return null
  return (
    <div className="spawn-error" role="alert" data-testid="spawn-error">
      <span>No se pudo abrir la consola: {spawnError}</span>
      <button className="button button--small" onClick={() => void appStore.addConsoleNextToActive()}>
        Reintentar
      </button>
      <button className="button button--small button--ghost" onClick={() => appStore.dismissSpawnError()}>
        Cerrar
      </button>
    </div>
  )
}

export function App(): React.JSX.Element {
  const consoles = useAppState((s) => s.consoles)
  const activeId = useAppState((s) => s.activeId)
  const sidebarVisible = useAppState((s) => s.sidebarVisible)

  useEffect(() => {
    startPtyRouting((id, exitCode) => appStore.handleExit(id, exitCode))
    startProcessPolling()
    const offMenu = window.termia.onMenu(handleMenu)
    if (!bootstrapped) {
      bootstrapped = true
      void appStore.addConsole()
      void appStore.loadRoutes()
    }
    return offMenu
  }, [])

  return (
    <div className="app">
      <TopBar />
      <div className="workspace">
        <ActivityBar />
        {sidebarVisible && (
          <aside className="sidebar" data-testid="sidebar" aria-label="Barra lateral">
            <RoutesView />
          </aside>
        )}
        <main className="main">
          <TabStrip />
          <SpawnError />
          <div className="terminals">
            {consoles.map((c) => (
              <TerminalView key={c.id} id={c.id} nonce={c.nonce} active={c.id === activeId} />
            ))}
          </div>
        </main>
      </div>
      <CloseConfirmation />
    </div>
  )
}
