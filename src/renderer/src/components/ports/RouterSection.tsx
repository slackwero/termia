import { useState } from 'react'
import type { ListeningPort, RouterResult, RouterRule } from '../../../../shared/ports'
import { protectedCovers } from '../../../../shared/routerCoverage'
import { relativeTime } from '../../../../shared/time'
import { firstUrl, listenStatus } from './portsModel'

const STATUS_TEXT = {
  escucha: '✓ escucha',
  'solo-local': 'escucha solo en esta Mac',
  nada: (port: number) => `nada escucha en ${port}`
} as const

function statusText(rule: RouterRule, ports: ListeningPort[]): string | null {
  const s = listenStatus(rule, ports)
  if (s === null) return null
  return s === 'nada' ? STATUS_TEXT.nada(rule.internalPort as number) : STATUS_TEXT[s]
}

function LockIcon(): React.JSX.Element {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
      <rect x="5" y="11" width="14" height="10" rx="2" />
      <path d="M8 11V7a4 4 0 0 1 8 0v4" />
    </svg>
  )
}

function RuleRow(p: { rule: RouterRule; ports: ListeningPort[]; busy: boolean; onClose: () => void }): React.JSX.Element {
  const { rule } = p
  const status = statusText(rule, p.ports)
  const meta = [rule.name, rule.toThisMac ? 'esta Mac' : 'otro equipo', rule.proto, rule.active ? null : 'inactiva', status]
    .filter(Boolean)
    .join(' · ')
  return (
    <li className="ports__row" data-testid="router-rule">
      <div className="ports__line">
        <span className="ports__number">{rule.external}</span>
        <span className="ports__label">→ {rule.target}</span>
        {rule.protected ? (
          <span className="ports__lock" title="Regla protegida: TermIA no la toca">
            <LockIcon />
            <span className="ports__sr">protegida</span>
          </span>
        ) : (
          rule.externalPort !== null && (
            <button className="button button--small" disabled={p.busy} onClick={p.onClose}>
              Cerrar
            </button>
          )
        )}
      </div>
      <div className="ports__meta">
        <span className="ports__muted ports__muted--wrap">{meta}</span>
      </div>
    </li>
  )
}

// Reglas de reenvío del router: lo que está expuesto a internet. Se leen una vez
// al abrir la vista; "Volver a leer" las pide de nuevo.
export function RouterSection(p: {
  result: RouterResult | null
  ports: ListeningPort[]
  busy: boolean
  reading: boolean
  actionOutput: string | null
  now: number
  onReread: () => void
  onOpen: (port: number) => void
  onClose: (port: number, name: string) => void
  onCopy: (text: string) => void
}): React.JSX.Element {
  const [value, setValue] = useState('')
  const [blocked, setBlocked] = useState<string | null>(null)
  const port = /^\d{1,5}$/.test(value) ? Number(value) : NaN
  const valid = port >= 1 && port <= 65535
  const rules = p.result?.rules ?? null
  const url = p.actionOutput ? firstUrl(p.actionOutput) : null

  const submit = (e: React.FormEvent): void => {
    e.preventDefault()
    if (!valid || p.busy) return
    if (rules && protectedCovers(port, rules)) {
      setBlocked('Ese puerto lo cubre una regla protegida.')
      return
    }
    setBlocked(null)
    p.onOpen(port)
  }

  return (
    <section className="ports__section ports__section--router" data-testid="ports-section-router">
      <div className="ports__heading-row">
        <h3 className="ports__heading">Router</h3>
        <button className="button button--small ports__reread" disabled={p.busy} onClick={p.onReread}>
          Volver a leer
        </button>
      </div>
      {p.result?.readAt != null && !p.reading && (
        <p className="routes__empty">Reglas leídas {relativeTime(p.result.readAt, p.now)}</p>
      )}
      {p.reading && (
        <p className="routes__empty" data-testid="router-loading">
          Leyendo el router…
        </p>
      )}
      {p.result?.error && (
        <p className="routes__empty system__error" data-testid="router-error">
          {p.result.error}
        </p>
      )}
      {rules && rules.length === 0 && <p className="routes__empty">El router no tiene reglas.</p>}
      {rules && rules.length > 0 && (
        <ul className="ports__list">
          {rules.map((r, i) => (
            <RuleRow
              key={`${r.external}:${r.name}:${i}`}
              rule={r}
              ports={p.ports}
              busy={p.busy}
              onClose={() => p.onClose(r.externalPort as number, r.name)}
            />
          ))}
        </ul>
      )}
      {p.result && p.result.other.length > 0 && <pre className="system__detail ports__pre">{p.result.other.join('\n')}</pre>}
      <form className="ports__open" onSubmit={submit}>
        <label className="ports__muted" htmlFor="ports-open-input">
          Abrir un puerto
        </label>
        <input
          id="ports-open-input"
          className="ports__input"
          type="number"
          min={1}
          max={65535}
          inputMode="numeric"
          value={value}
          onChange={(e) => {
            setValue(e.target.value)
            setBlocked(null)
          }}
        />
        <button className="button button--small" type="submit" disabled={!valid || p.busy}>
          Abrir
        </button>
      </form>
      {blocked && (
        <p className="routes__empty system__error" data-testid="router-blocked">
          {blocked}
        </p>
      )}
      {p.actionOutput && (
        <div className="ports__output">
          <pre className="system__detail ports__pre" data-testid="router-output">
            {p.actionOutput}
          </pre>
          {url && (
            <button className="button button--small" onClick={() => p.onCopy(url)}>
              Copiar URL
            </button>
          )}
        </div>
      )}
    </section>
  )
}
