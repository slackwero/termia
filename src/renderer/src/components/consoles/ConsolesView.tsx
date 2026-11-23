import { composeTabName } from '../../../../shared/naming'
import { claudeIndicator } from '../../state/claude'
import type { ConsoleState } from '../../state/consoleState'
import { appStore, projectColorOf, useAppState } from '../../state/store'
import { getTerminal } from '../../terminal/registry'
import { PinIcon } from '../PinIcon'
import { consoleKind, type ConsoleKind } from './consoleKind'
import { groupConsolesByProject } from './consolesGrouping'

const NO_PROJECT_COLOR = '#8A939E'

// El ícono redondo de cada consola: la chispa de Claude Code sobre su naranja, o
// el >_ de una terminal.
function ConsoleIcon({ kind }: { kind: ConsoleKind }): React.JSX.Element {
  const label = kind === 'claude' ? 'Claude Code' : 'Terminal'
  return (
    <span className={`console-icon console-icon--${kind}`} data-testid="console-icon" data-kind={kind} role="img" aria-label={label}>
      {kind === 'claude' ? (
        <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
          <g stroke="currentColor" strokeWidth="2.6" strokeLinecap="round">
            <path d="M12 2.5v6M12 15.5v6M2.5 12h6M15.5 12h6M5.3 5.3l4.2 4.2M14.5 14.5l4.2 4.2M18.7 5.3l-4.2 4.2M9.5 14.5l-4.2 4.2" />
          </g>
        </svg>
      ) : (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M5 7l5 5-5 5M12.5 17.5H19" />
        </svg>
      )}
    </span>
  )
}

function BranchIcon(): React.JSX.Element {
  return (
    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
      <circle cx="6" cy="5" r="2.2" />
      <circle cx="6" cy="19" r="2.2" />
      <circle cx="18" cy="8" r="2.2" />
      <path d="M6 7.2v9.6M18 10.2c0 4-4 4-10.5 6.6" />
    </svg>
  )
}

function ConsoleRow({ c, active }: { c: ConsoleState; active: boolean }): React.JSX.Element {
  const name = composeTabName({
    project: c.project?.name ?? null,
    phase: c.phase,
    commandLine: c.commandLine,
    shellName: c.shellName,
    processName: c.processName,
    manualName: c.manualName,
    claudeTitle: c.claude?.title ?? null
  })
  const root = c.project?.root ?? null
  const color = useAppState((s) => (root ? projectColorOf(s, root) : NO_PROJECT_COLOR))
  const claude = claudeIndicator(c.claude)
  const branch = c.git?.branch ?? null
  return (
    <li>
      <button
        className={active ? 'console-row console-row--active' : 'console-row'}
        data-testid="console-row"
        data-active={active ? 'true' : 'false'}
        title={name.full}
        aria-current={active ? 'true' : undefined}
        onClick={() => {
          appStore.activate(c.id)
          getTerminal(c.id)?.focus()
        }}
      >
        <span className="console-row__color" style={{ background: color }} aria-hidden="true" />
        <span className="console-row__icon">
          <ConsoleIcon kind={consoleKind(c)} />
          {claude && (
            <span
              className={`tab__claude tab__claude--${claude.state} console-row__state`}
              data-testid="console-claude"
              data-state={claude.state}
              title={claude.label}
              aria-label={claude.label}
              role="img"
            />
          )}
        </span>
        <span className="console-row__text">
          <span className="console-row__name">
            {c.pinned && <PinIcon />}
            {name.full}
          </span>
          {(branch || c.commandLine) && (
            <span className="console-row__detail">
              {branch && (
                <span className="console-row__branch" data-testid="console-branch">
                  <BranchIcon />
                  {branch}
                </span>
              )}
              {branch && c.commandLine && ' · '}
              {c.commandLine && <span data-testid="console-command">{c.commandLine}</span>}
            </span>
          )}
        </span>
      </button>
    </li>
  )
}

export function ConsolesView(): React.JSX.Element {
  const consoles = useAppState((s) => s.consoles)
  const activeId = useAppState((s) => s.activeId)
  // Con un editor activo no se ve ninguna consola: ninguna se resalta.
  const activeEditorId = useAppState((s) => s.activeEditorId)
  const groups = groupConsolesByProject(consoles)
  return (
    <section className="consoles" data-testid="view-consoles" aria-label="Consolas">
      <header className="routes__header">
        <h2 className="section-title">CONSOLAS</h2>
        {/* Igual que el + de la tira de pestañas: abre otra consola junto a la activa. */}
        <button
          className="icon-button"
          data-testid="consoles-new"
          aria-label="Nueva consola"
          title="Nueva consola (⌘T)"
          onClick={() => void appStore.addConsoleNextToActive()}
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
            <path d="M12 5v14M5 12h14" />
          </svg>
        </button>
      </header>
      {groups.length === 0 && <p className="routes__empty">No hay consolas abiertas.</p>}
      {groups.map((g) => (
        <div key={g.key} className="consoles__group">
          <h3 className="routes__subtitle">{g.name}</h3>
          <ul className="consoles__list">
            {g.consoles.map((c) => (
              <ConsoleRow key={c.id} c={c} active={activeEditorId === null && c.id === activeId} />
            ))}
          </ul>
        </div>
      ))}
    </section>
  )
}
