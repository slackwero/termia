import { useEffect } from 'react'
import { composeTabName } from '../../shared/naming'
import type { MenuAction } from '../../shared/types'
import { ActivityBar } from './components/ActivityBar'
import { ConfirmDialog } from './components/ConfirmDialog'
import { ExplainPanel } from './components/ExplainPanel'
import { Sidebar } from './components/Sidebar'
import { PaneResizer, usePaneWidths } from './components/PaneResizer'
import { StatusBar } from './components/StatusBar'
import { TabStrip } from './components/TabStrip'
import { ToolsPanel } from './components/tools/ToolsPanel'
import { TopBar } from './components/TopBar'
import { FileIcon } from './components/tools/fileIcons'
import { startExplorerSync } from './state/explorerSync'
import { SIDEBAR_DEFAULT, SIDEBAR_MIN, TOOLS_DEFAULT, TOOLS_MIN } from './state/sidebarWidth'
import { startGitPolling } from './state/gitPolling'
import { appStore, startProcessPolling, useAppState } from './state/store'
import { getTerminal, startPtyRouting } from './terminal/registry'
import { TerminalView } from './terminal/TerminalView'

let bootstrapped = false

// Las acciones propias de TermIA se deciden por la pestaña activa. Las nativas
// del menú Editar (copiar, pegar, deshacer…) son roles del sistema y no pasan por aquí.
function handleMenu(action: MenuAction): void {
  const { activeId, activeEditorId } = appStore.getState()
  // La consola activa, solo si es la pestaña activa: con un editor activo, las
  // acciones de la consola no hacen nada.
  const consoleId = activeEditorId === null ? activeId : null
  switch (action.type) {
    case 'newConsole':
      void appStore.addConsoleNextToActive()
      break
    case 'closeConsole':
      if (activeEditorId !== null) appStore.requestCloseEditor(activeEditorId)
      else if (activeId) void appStore.requestClose(activeId)
      break
    case 'goToTab':
      appStore.activateTabAt(action.index)
      break
    case 'prevTab':
      appStore.cycleTab(-1)
      break
    case 'nextTab':
      appStore.cycleTab(1)
      break
    case 'clear':
      getTerminal(consoleId)?.clear()
      break
    case 'toggleSidebar':
      appStore.toggleSidebar()
      break
    case 'explainError':
      if (consoleId) void appStore.explainLast(consoleId)
      break
    case 'toggleToolsPanel':
      appStore.toggleToolsPanel()
      break
    case 'globalSearch':
      appStore.showToolsView('search')
      break
    case 'save':
      // Solo un editor guarda: con una consola activa, ⌘S no hace nada.
      if (activeEditorId !== null) void appStore.saveEditor(activeEditorId)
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

// Con un editor activo, el área principal muestra su archivo. Por ahora es solo
// su ruta: el contenido lo dibuja el editor, que todavía no está.
function EditorPlaceholder(): React.JSX.Element | null {
  const editor = useAppState((s) => s.editors.find((e) => e.id === s.activeEditorId))
  if (!editor) return null
  return (
    <div className="editor-placeholder" data-testid="editor-placeholder">
      <FileIcon name={editor.rel} />
      <span>{editor.rel}</span>
    </div>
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
  const activeEditorId = useAppState((s) => s.activeEditorId)
  const sidebarVisible = useAppState((s) => s.sidebarVisible)
  const toolsVisible = useAppState((s) => s.toolsPanel.visible)
  const widths = usePaneWidths(sidebarVisible, toolsVisible)

  useEffect(() => {
    startPtyRouting((id, exitCode) => appStore.handleExit(id, exitCode))
    startProcessPolling()
    startGitPolling()
    startExplorerSync()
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
        {sidebarVisible && <Sidebar width={widths.sidebar} />}
        {sidebarVisible && (
          <PaneResizer
            testId="sidebar-resizer"
            label="Ancho de la barra lateral"
            min={SIDEBAR_MIN}
            max={widths.sidebarMax}
            initial={SIDEBAR_DEFAULT}
            width={widths.sidebar}
            onChange={widths.setSidebar}
          />
        )}
        {toolsVisible && <ToolsPanel width={widths.panel} />}
        {toolsVisible && (
          <PaneResizer
            testId="tools-resizer"
            label="Ancho del panel de herramientas"
            min={TOOLS_MIN}
            max={widths.panelMax}
            initial={TOOLS_DEFAULT}
            width={widths.panel}
            onChange={widths.setPanel}
          />
        )}
        <main className="main">
          <TabStrip />
          <SpawnError />
          <div className="terminals">
            {consoles.map((c) => (
              <TerminalView key={c.id} id={c.id} nonce={c.nonce} active={activeEditorId === null && c.id === activeId} />
            ))}
            {activeEditorId !== null && <EditorPlaceholder />}
          </div>
          <ExplainPanel />
          <StatusBar />
        </main>
      </div>
      <CloseConfirmation />
    </div>
  )
}
