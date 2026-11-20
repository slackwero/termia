import { appStore, useAppState } from '../state/store'

export function TabStrip(): React.JSX.Element {
  const consoles = useAppState((s) => s.consoles)
  const activeId = useAppState((s) => s.activeId)

  return (
    <nav className="tabstrip" aria-label="Consolas">
      {consoles.map((c) => {
        const active = c.id === activeId
        return (
          <div key={c.id} className={active ? 'tab tab--active' : 'tab'} data-testid="tab">
            <button className="tab__label" aria-current={active ? 'true' : undefined} onClick={() => appStore.activate(c.id)}>
              {c.shellName}
            </button>
            <button className="tab__close" aria-label={`Cerrar la consola ${c.shellName}`} onClick={() => appStore.closeConsole(c.id)}>
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                <path d="M6 6l12 12M18 6L6 18" />
              </svg>
            </button>
          </div>
        )
      })}
      <button className="tab-new" aria-label="Nueva consola" onClick={() => void appStore.addConsole()}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
          <path d="M12 5v14M5 12h14" />
        </svg>
      </button>
    </nav>
  )
}
