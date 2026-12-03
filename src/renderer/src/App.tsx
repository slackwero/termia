import { lazy, Suspense, useEffect, useState } from 'react'
import { composeTabName } from '../../shared/naming'
import type { MenuAction } from '../../shared/types'
import { ActivityBar } from './components/ActivityBar'
import { ConfirmDialog } from './components/ConfirmDialog'
import { EditorBoundary } from './components/EditorBoundary'
import { ExplainPanel } from './components/ExplainPanel'
import { Sidebar } from './components/Sidebar'
import { PaneResizer, usePaneWidths } from './components/PaneResizer'
import { StatusBar } from './components/StatusBar'
import { TabStrip } from './components/TabStrip'
import { ToolsPanel } from './components/tools/ToolsPanel'
import { TopBar } from './components/TopBar'
import { focusEditor, getEditor, saveEditor } from './editor/registry'
import { startExplorerSync } from './state/explorerSync'
import { SIDEBAR_DEFAULT, SIDEBAR_MIN, TOOLS_DEFAULT, TOOLS_MIN } from './state/sidebarWidth'
import { startGitPolling } from './state/gitPolling'
import { requestSearchFocus } from './state/searchState'
import { activeConsoleId, appStore, startProcessPolling, useAppState, type EditorTab } from './state/store'
import { SettingsView } from './components/settings/SettingsView'
import { getTerminal, startPtyRouting } from './terminal/registry'
import { TerminalView } from './terminal/TerminalView'
import { setGitlabReveal } from './state/gitlabActivity'

let bootstrapped = false

// El editor (CodeMirror) se carga al abrir el primer archivo: la ventana
// arranca sin él y la consola no lo espera.
const EditorView = lazy(() => import('./editor/EditorView').then((m) => ({ default: m.EditorView })))
// El log de un job de GitLab: también con CodeMirror, así que también diferido.
const CiLogView = lazy(() => import('./editor/CiLogView').then((m) => ({ default: m.CiLogView })))

// Ir a una pestaña de editor con el teclado le da el foco, aunque estuviera en
// el panel de herramientas. Se espera a que la pestaña se vea: un editor oculto
// no recibe el foco. Las consolas se enfocan solas al activarse.
function focusActiveEditor(): void {
  const id = appStore.getState().activeEditorId
  if (id !== null) requestAnimationFrame(() => focusEditor(id))
}

// Las acciones propias de TermIA se deciden por la pestaña activa. Las nativas
// del menú Editar (copiar, pegar, deshacer…) son roles del sistema y no pasan por aquí.
function handleMenu(action: MenuAction): void {
  const s = appStore.getState()
  const { activeId, activeEditorId } = s
  // La consola activa, solo si es la pestaña activa: con un editor o Configuración
  // activos, las acciones de la consola no hacen nada.
  const consoleId = activeConsoleId(s)
  switch (action.type) {
    case 'newConsole':
      void appStore.addConsoleNextToActive()
      break
    case 'closeConsole':
      if (s.settingsActive) appStore.closeSettings()
      else if (activeEditorId !== null) appStore.requestCloseEditor(activeEditorId)
      else if (activeId) void appStore.requestClose(activeId)
      break
    case 'goToTab':
      appStore.activateTabAt(action.index)
      focusActiveEditor()
      break
    case 'prevTab':
      appStore.cycleTab(-1)
      focusActiveEditor()
      break
    case 'nextTab':
      appStore.cycleTab(1)
      focusActiveEditor()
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
    case 'globalSearch': {
      // El texto seleccionado del editor activo, de una sola línea, va al campo.
      const view = activeEditorId !== null ? getEditor(activeEditorId)?.view : undefined
      const sel = view?.state.selection.main
      const picked = view && sel && !sel.empty ? view.state.sliceDoc(sel.from, sel.to) : ''
      appStore.showToolsView('search')
      requestSearchFocus(picked !== '' && !/[\r\n]/.test(picked) ? picked : undefined)
      break
    }
    case 'openSettings':
      appStore.openSettings()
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

// Cerrar un editor con cambios sin guardar: Guardar (y cerrar si se guardó),
// No guardar o Cancelar. Si guardar falla, el editor queda abierto con el aviso.
function EditorCloseConfirmation(): React.JSX.Element | null {
  const editor = useAppState((s) => s.editors.find((e) => e.id === s.confirmCloseEditorId) ?? null)
  if (!editor) return null
  return <EditorCloseDialog key={editor.id} editor={editor} />
}

function EditorCloseDialog({ editor }: { editor: EditorTab }): React.JSX.Element {
  // Mientras guarda, ningún botón responde: ni otro Guardar ni «No guardar» ni Cancelar.
  const [saving, setSaving] = useState(false)
  const name = editor.rel.split('/').pop() || editor.rel
  // Un archivo borrado por fuera también pregunta: Guardar lo vuelve a crear.
  const deleted = getEditor(editor.id)?.diskHash === null
  // Cuando el diálogo ya se cerró: mientras está abierto, nada fuera de él recibe el foco.
  const backToEditor = (): void => {
    requestAnimationFrame(() => focusEditor(editor.id))
  }
  return (
    <ConfirmDialog
      message={
        deleted
          ? `«${name}» ya no existe en el disco. ¿Guardarlo antes de cerrar?`
          : `«${name}» tiene cambios sin guardar. ¿Guardarlos antes de cerrar?`
      }
      confirmLabel={saving ? 'Guardando…' : 'Guardar'}
      confirmKind="primary"
      cancelLabel="Cancelar"
      busy={saving}
      alt={{ label: 'No guardar', onClick: () => appStore.closeEditor(editor.id) }}
      onConfirm={() => {
        if (saving) return
        setSaving(true)
        void appStore.saveEditor(editor.id).then((saved) => {
          if (saved) {
            appStore.closeEditor(editor.id)
            return
          }
          // No se guardó: el editor queda abierto, con el aviso de por qué y el foco.
          setSaving(false)
          appStore.cancelCloseEditor()
          backToEditor()
        })
      }}
      onCancel={() => {
        appStore.cancelCloseEditor()
        backToEditor()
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
  const activeEditorId = useAppState((s) => s.activeEditorId)
  const activeConsole = useAppState(activeConsoleId)
  const settingsActive = useAppState((s) => s.settingsActive)
  const editors = useAppState((s) => s.editors)
  const sidebarVisible = useAppState((s) => s.sidebarVisible)
  const toolsVisible = useAppState((s) => s.toolsPanel.visible)
  const widths = usePaneWidths(sidebarVisible, toolsVisible)

  useEffect(() => {
    startPtyRouting((id, exitCode) => appStore.handleExit(id, exitCode))
    startProcessPolling()
    startGitPolling()
    startExplorerSync()
    // ⌘S y el Guardar de la confirmación de cierre guardan por el registro de editores.
    appStore.setEditorSaver(saveEditor)
    const offMenu = window.termia.onMenu(handleMenu)
    // Un clic en una notificación de Claude Code activa su consola.
    const offActivate = window.termia.onActivateConsole((id) => appStore.activate(id))
    // El clic en un aviso de pipeline: la vista GitLab con ese pipeline desplegado.
    const offPipeline = window.termia.gitlab.onRevealPipeline((p) => {
      appStore.openView('gitlab')
      setGitlabReveal(p)
    })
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
    // Los ajustes llegan antes de la primera consola: así nace con su tamaño de letra.
    // Después, con «Reabrir las consolas» encendido, vuelven las pestañas de la
    // última vez; si no hay nada que reabrir (o algo falla), una consola nueva.
    const offSettings = window.termia.settings.onChange((s) => appStore.setSettings(s))
    if (!bootstrapped) {
      bootstrapped = true
      void window.termia.settings
        .get()
        .then((s) => {
          appStore.setSettings(s)
          return s.settings.reopenConsoles ? window.termia.layout.get() : null
        })
        .catch(() => null)
        .then((plan) => (plan ? appStore.restoreLayout(plan) : appStore.addConsole()))
        .catch(() => appStore.addConsole())
        .finally(() => appStore.startLayoutReporting())
      void appStore.loadRoutes()
    }
    return () => {
      offSettings()
      offMenu()
      offActivate()
      offPipeline()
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
              <TerminalView key={c.id} id={c.id} nonce={c.nonce} active={c.id === activeConsole} />
            ))}
            {settingsActive && <SettingsView />}
            {editors.length > 0 && (
              <Suspense fallback={null}>
                {/* Uno por pestaña: si el editor no carga, cada una lo dice y las consolas siguen. */}
                {editors.map((e) => (
                  <EditorBoundary key={e.id} id={e.id} active={e.id === activeEditorId}>
                    {e.log ? <CiLogView editor={e} active={e.id === activeEditorId} /> : <EditorView editor={e} active={e.id === activeEditorId} />}
                  </EditorBoundary>
                ))}
              </Suspense>
            )}
          </div>
          <ExplainPanel />
          <StatusBar />
        </main>
      </div>
      <CloseConfirmation />
      <EditorCloseConfirmation />
    </div>
  )
}
