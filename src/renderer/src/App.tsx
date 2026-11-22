import { useEffect } from 'react'
import { composeTabName } from '../../shared/naming'
import type { MenuAction } from '../../shared/types'
import { ActivityBar } from './components/ActivityBar'
import { ConfirmDialog } from './components/ConfirmDialog'
import { ExplainPanel } from './components/ExplainPanel'
import { Sidebar } from './components/Sidebar'
import { SidebarResizer, useSidebarWidth } from './components/SidebarResizer'
import { StatusBar } from './components/StatusBar'
import { TabStrip } from './components/TabStrip'
import { TopBar } from './components/TopBar'
import { startGitPolling } from './state/gitPolling'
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
    case 'explainError':
      if (activeId) void appStore.explainLast(activeId)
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
  const [sidebarWidth, setSidebarWidth] = useSidebarWidth()

  useEffect(() => {
    startPtyRouting((id, exitCode) => appStore.handleExit(id, exitCode))
    startProcessPolling()
    startGitPolling()
    const offMenu = window.termia.onMenu(handleMenu)
    // Un clic en una notificación de Claude Code activa su consola.
    const offActivate = window.termia.onActivateConsole((id) => appStore.activate(id))
    // Qué consola está "a la vista": la activa, con la ventana enfocada y visible.
    const onFocus = (): void => appStore.setWindowFocused(document.visibilityState === 'visible')
    const onBlur = (): void => appStore.setWindowFocused(false)
    const onVisibility = (): void => {
      if (document.visibilityState !== 'visible') appStore.setWindowFocused(false)
      else if (document.hasFocus()) appStore.setWindowFocused(true)
    }
    window.addEventListener('focus', onFocus)
    window.addEventListener('blur', onBlur)
    document.addEventListener('visibilitychange', onVisibility)
    appStore.syncWindowFocus()
    if (!bootstrapped) {
      bootstrapped = true
      void appStore.addConsole()
      void appStore.loadRoutes()
    }
    return () => {
      offMenu()
      offActivate()
      window.removeEventListener('focus', onFocus)
      window.removeEventListener('blur', onBlur)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [])

  return (
    <div className="app">
      <TopBar />
      <div className="workspace">
        <ActivityBar />
        {sidebarVisible && <Sidebar width={sidebarWidth} />}
        {sidebarVisible && <SidebarResizer width={sidebarWidth} onChange={setSidebarWidth} />}
        <main className="main">
          <TabStrip />
          <SpawnError />
          <div className="terminals">
            {consoles.map((c) => (
              <TerminalView key={c.id} id={c.id} nonce={c.nonce} active={c.id === activeId} />
            ))}
          </div>
          <ExplainPanel />
          <StatusBar />
        </main>
      </div>
      <CloseConfirmation />
    </div>
  )
}
