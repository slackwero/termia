import { useEffect, useRef } from 'react'
import { appStore } from '../../state/store'
import { GearIcon } from './GearIcon'

// La pestaña Configuración en la tira: una sola, nunca fijada.
export function SettingsTabLabel({ active }: { active: boolean }): React.JSX.Element {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (active) ref.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [active])
  return (
    <div
      ref={ref}
      className={`tab tab--settings${active ? ' tab--active' : ''}`}
      data-testid="tab"
      data-kind="settings"
      data-active={active ? 'true' : 'false'}
      style={{ borderTopColor: active ? 'var(--accent)' : 'transparent' }}
    >
      <button className="tab__label" aria-current={active ? 'true' : undefined} onClick={() => appStore.openSettings()}>
        <GearIcon size={14} />
        <span className="tab__file">Configuración</span>
      </button>
      <button className="tab__close" aria-label="Cerrar Configuración" onClick={() => appStore.closeSettings()}>
        <svg className="tab__close-x" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
          <path d="M6 6l12 12M18 6L6 18" />
        </svg>
      </button>
    </div>
  )
}
