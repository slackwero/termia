import { composeTabName } from '../../../../shared/naming'
import { colorForProject } from '../../../../shared/palette'
import { claudeIndicator } from '../../state/claude'
import type { ConsoleState } from '../../state/consoleState'
import { appStore, useAppState } from '../../state/store'
import { getTerminal } from '../../terminal/registry'
import { groupConsolesByProject } from './consolesGrouping'

const NO_PROJECT_COLOR = '#8A939E'

function ConsoleRow({ c, active }: { c: ConsoleState; active: boolean }): React.JSX.Element {
  const overrides = useAppState((s) => s.colorOverrides)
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
        <span className="tab__color" style={{ background: color }} aria-hidden="true" />
        {claude && (
          <span
            className={`tab__claude tab__claude--${claude.state}`}
            data-testid="console-claude"
            data-state={claude.state}
            title={claude.label}
            aria-label={claude.label}
            role="img"
          />
        )}
        <span className="console-row__text">
          <span className="console-row__name">{name.full}</span>
          {(branch || c.commandLine) && (
            <span className="console-row__detail">
              {branch && <span data-testid="console-branch">{branch}</span>}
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
  const groups = groupConsolesByProject(consoles)
  return (
    <section className="consoles" data-testid="view-consoles" aria-label="Consolas abiertas">
      <header className="routes__header">
        <h2 className="section-title">CONSOLAS ABIERTAS</h2>
      </header>
      {groups.length === 0 && <p className="routes__empty">No hay consolas abiertas.</p>}
      {groups.map((g) => (
        <div key={g.key} className="consoles__group">
          <h3 className="routes__subtitle">{g.name}</h3>
          <ul className="consoles__list">
            {g.consoles.map((c) => (
              <ConsoleRow key={c.id} c={c} active={c.id === activeId} />
            ))}
          </ul>
        </div>
      ))}
    </section>
  )
}
