import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { composeTabName } from '../../../shared/naming'
import { colorForProject, type PaletteColor } from '../../../shared/palette'
import { claudeIndicator } from '../state/claude'
import { secretsLabel, type ConsoleState } from '../state/consoleState'
import { appStore, useAppState } from '../state/store'
import { getTerminal } from '../terminal/registry'
import { EditorTabLabel } from './EditorTabLabel'
import { formatGitSummary } from './statusBarFormat'
import { SecretsMenu } from './SecretsMenu'

const NO_PROJECT_COLOR = '#8A939E'

function Tab({ c, active, overrides }: { c: ConsoleState; active: boolean; overrides: Readonly<Record<string, PaletteColor>> }) {
  const [editing, setEditing] = useState(false)
  const [secretsMenu, setSecretsMenu] = useState<{ x: number; y: number } | null>(null)
  const ref = useRef<HTMLDivElement>(null)

  // Si las pestañas no caben, la activa se trae a la vista.
  useEffect(() => {
    if (active) ref.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [active])
  // Si la lista de secretos se vacía sin usar el botón del menú (por ejemplo, con
  // `termia-secreto descargar` en la consola), el menú se cierra del todo: si no,
  // reaparecería abierto al cargar de nuevo.
  const hasSecrets = c.secrets.length > 0
  useEffect(() => {
    if (!hasSecrets) setSecretsMenu(null)
  }, [hasSecrets])
  const name = composeTabName({
    project: c.project?.name ?? null,
    phase: c.phase,
    commandLine: c.commandLine,
    shellName: c.shellName,
    processName: c.processName,
    manualName: c.manualName,
    claudeTitle: c.claude?.title ?? null
  })
  const color = c.project ? colorForProject(c.project.root, overrides) : NO_PROJECT_COLOR
  const claude = claudeIndicator(c.claude)

  const finish = (value: string | null): void => {
    setEditing(false)
    if (value !== null) appStore.dispatch(c.id, { type: 'rename', name: value })
    getTerminal(c.id)?.focus()
  }

  return (
    <div
      ref={ref}
      className={active ? 'tab tab--active' : 'tab'}
      data-testid="tab"
      data-kind="console"
      data-active={active ? 'true' : 'false'}
      style={{ borderTopColor: active ? color : 'transparent' }}
    >
      {editing ? (
        <input
          className="tab__rename"
          aria-label="Nombre de la consola"
          defaultValue={c.manualName ?? ''}
          placeholder={name.full}
          autoFocus
          onKeyDown={(e) => {
            if (e.key === 'Enter') finish(e.currentTarget.value)
            if (e.key === 'Escape') finish(null)
          }}
          onBlur={(e) => finish(e.currentTarget.value)}
        />
      ) : (
        <button
          className="tab__label"
          title={c.git ? `${name.full} · ${formatGitSummary(c.git).branch}` : name.full}
          aria-current={active ? 'true' : undefined}
          onClick={() => appStore.activate(c.id)}
          onDoubleClick={() => setEditing(true)}
        >
          <span className="tab__color" data-testid="tab-color" style={{ background: color }} aria-hidden="true" />
          {claude && (
            <span
              className={`tab__claude tab__claude--${claude.state}`}
              data-testid="tab-claude"
              data-state={claude.state}
              title={claude.label}
              aria-label={claude.label}
              role="img"
            />
          )}
          {name.project ? (
            <>
              <span className="tab__project" style={{ color }}>
                {name.project}
              </span>
              <span className="tab__activity"> · {name.activity}</span>
            </>
          ) : (
            <span className="tab__activity">{name.full}</span>
          )}
        </button>
      )}
      {c.secrets.length > 0 && (
        <button
          className="tab__secrets"
          data-testid="tab-secrets"
          title={secretsLabel(c.secrets)}
          aria-label={secretsLabel(c.secrets)}
          aria-haspopup="dialog"
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect()
            setSecretsMenu({ x: r.left, y: r.bottom + 4 })
          }}
        >
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="8" cy="15" r="4" />
            <path d="M10.8 12.2L20 3M16 7l3 3M14 9l2 2" />
          </svg>
        </button>
      )}
      {secretsMenu &&
        c.secrets.length > 0 &&
        createPortal(<SecretsMenu console={c} x={secretsMenu.x} y={secretsMenu.y} onClose={() => setSecretsMenu(null)} />, document.body)}
      <button className="tab__close" aria-label={`Cerrar la consola ${name.full}`} onClick={() => void appStore.requestClose(c.id)}>
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
          <path d="M6 6l12 12M18 6L6 18" />
        </svg>
      </button>
    </div>
  )
}

// Consolas y editores juntos, en el orden de la tira. Con un editor activo,
// ninguna consola se ve como activa.
export function TabStrip(): React.JSX.Element {
  const tabOrder = useAppState((s) => s.tabOrder)
  const consoles = useAppState((s) => s.consoles)
  const editors = useAppState((s) => s.editors)
  const activeId = useAppState((s) => s.activeId)
  const activeEditorId = useAppState((s) => s.activeEditorId)
  const overrides = useAppState((s) => s.colorOverrides)

  return (
    <nav className="tabstrip" aria-label="Pestañas">
      {tabOrder.map((t) => {
        if (t.kind === 'console') {
          const c = consoles.find((x) => x.id === t.id)
          return c ? <Tab key={`console:${c.id}`} c={c} active={activeEditorId === null && c.id === activeId} overrides={overrides} /> : null
        }
        const e = editors.find((x) => x.id === t.id)
        return e ? (
          <EditorTabLabel key={`editor:${e.id}`} editor={e} active={e.id === activeEditorId} color={colorForProject(e.root, overrides)} />
        ) : null
      })}
      <button className="tab-new" aria-label="Nueva consola" onClick={() => void appStore.addConsoleNextToActive()}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
          <path d="M12 5v14M5 12h14" />
        </svg>
      </button>
    </nav>
  )
}
