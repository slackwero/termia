import { useEffect, useRef, useState } from 'react'
import { composeTabName } from '../../../shared/naming'
import { colorForProject, type PaletteColor } from '../../../shared/palette'
import type { ConsoleState } from '../state/consoleState'
import { appStore, useAppState } from '../state/store'
import { getTerminal } from '../terminal/registry'

const NO_PROJECT_COLOR = '#8A939E'

function Tab({ c, active, overrides }: { c: ConsoleState; active: boolean; overrides: Readonly<Record<string, PaletteColor>> }) {
  const [editing, setEditing] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  // Si las pestañas no caben, la activa se trae a la vista.
  useEffect(() => {
    if (active) ref.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [active])
  const name = composeTabName({
    project: c.project?.name ?? null,
    phase: c.phase,
    commandLine: c.commandLine,
    shellName: c.shellName,
    processName: c.processName,
    manualName: c.manualName
  })
  const color = c.project ? colorForProject(c.project.root, overrides) : NO_PROJECT_COLOR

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
          title={name.full}
          aria-current={active ? 'true' : undefined}
          onClick={() => appStore.activate(c.id)}
          onDoubleClick={() => setEditing(true)}
        >
          <span className="tab__color" data-testid="tab-color" style={{ background: color }} aria-hidden="true" />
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
      <button className="tab__close" aria-label={`Cerrar la consola ${name.full}`} onClick={() => void appStore.requestClose(c.id)}>
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
          <path d="M6 6l12 12M18 6L6 18" />
        </svg>
      </button>
    </div>
  )
}

export function TabStrip(): React.JSX.Element {
  const consoles = useAppState((s) => s.consoles)
  const activeId = useAppState((s) => s.activeId)
  const overrides = useAppState((s) => s.colorOverrides)

  return (
    <nav className="tabstrip" aria-label="Consolas">
      {consoles.map((c) => (
        <Tab key={c.id} c={c} active={c.id === activeId} overrides={overrides} />
      ))}
      <button className="tab-new" aria-label="Nueva consola" onClick={() => void appStore.addConsoleNextToActive()}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
          <path d="M12 5v14M5 12h14" />
        </svg>
      </button>
    </nav>
  )
}
