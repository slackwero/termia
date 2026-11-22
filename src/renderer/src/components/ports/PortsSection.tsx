import { useState } from 'react'
import { composeTabName } from '../../../../shared/naming'
import type { ListeningPort, PortGroup } from '../../../../shared/ports'
import { appStore, useAppState } from '../../state/store'
import { summary } from './portsModel'

export type PortAsk = { kind: 'kill'; port: ListeningPort } | { kind: 'stop'; port: ListeningPort }

function exposureText(p: ListeningPort): string {
  if (p.exposure === 'all') return 'visible en tu red'
  if (p.exposure === 'local') return 'solo esta Mac'
  return p.addresses.join(', ')
}

function useConsoleName(id: string | null): string | null {
  const c = useAppState((s) => (id ? s.consoles.find((x) => x.id === id) : undefined))
  if (!c) return null
  return composeTabName({
    project: c.project?.name ?? null,
    phase: c.phase,
    commandLine: c.commandLine,
    shellName: c.shellName,
    processName: c.processName,
    manualName: c.manualName,
    claudeTitle: c.claude?.title ?? null
  }).full
}

function PortRow(p: { port: ListeningPort; onAsk: (a: PortAsk) => void }): React.JSX.Element {
  const { port } = p
  const consoleName = useConsoleName(port.consoleId)
  const meta = port.container ? port.container.image : consoleName ? `${port.process} · PID ${port.pid}` : `PID ${port.pid}`
  return (
    <li className="ports__row" data-testid="port">
      <div className="ports__line">
        <span className="ports__number">{port.port}</span>
        {port.consoleId && consoleName ? (
          <button
            className="ports__console"
            data-testid="port-console"
            onClick={() => appStore.activate(port.consoleId as string)}
          >
            {consoleName}
          </button>
        ) : (
          <span className="ports__label">{port.label}</span>
        )}
        {port.action === 'terminar' && (
          <button className="button button--small" onClick={() => p.onAsk({ kind: 'kill', port })}>
            Terminar
          </button>
        )}
        {port.action === 'detener' && (
          <button className="button button--small" onClick={() => p.onAsk({ kind: 'stop', port })}>
            Detener
          </button>
        )}
      </div>
      <div className="ports__meta">
        <span
          className={port.exposure === 'all' ? 'ports__chip ports__chip--all' : 'ports__chip'}
          data-testid="port-exposure"
        >
          {exposureText(port)}
        </span>
        <span className="ports__muted">{meta}</span>
      </div>
    </li>
  )
}

// Una sección de puertos locales. Las plegables (Apps, macOS) empiezan cerradas
// y muestran un resumen de nombres.
export function PortsSection(p: {
  group: PortGroup
  title: string
  ports: ListeningPort[]
  collapsible: boolean
  empty?: string
  onAsk: (a: PortAsk) => void
}): React.JSX.Element | null {
  const [open, setOpen] = useState(!p.collapsible)
  if (p.collapsible && p.ports.length === 0) return null
  return (
    <section className="ports__section" data-testid={`ports-section-${p.group}`}>
      {p.collapsible ? (
        <button className="ports__toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
          <span className="ports__caret" aria-hidden="true">
            {open ? '▾' : '▸'}
          </span>
          <span className="ports__title">
            {p.title} ({p.ports.length})
          </span>
          {!open && <span className="ports__summary">{summary(p.ports)}</span>}
        </button>
      ) : (
        <h3 className="ports__heading">{p.title}</h3>
      )}
      {open && p.ports.length === 0 && p.empty && <p className="routes__empty">{p.empty}</p>}
      {open && p.ports.length > 0 && (
        <ul className="ports__list">
          {p.ports.map((x) => (
            <PortRow key={`${x.pid}:${x.port}`} port={x} onAsk={p.onAsk} />
          ))}
        </ul>
      )}
    </section>
  )
}
