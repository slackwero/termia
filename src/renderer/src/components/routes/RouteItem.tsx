interface RouteItemProps {
  label: string
  path: string
  displayPath: string
  color: string
  meta?: string
  missing: boolean
  // `here`: ⌘ clic, abrir en la consola activa en vez de en una nueva.
  onOpen: (here: boolean) => void
  onContextMenu?: (x: number, y: number) => void
}

export function RouteItem(p: RouteItemProps): React.JSX.Element {
  return (
    <button
      className={p.missing ? 'route route--missing' : 'route'}
      data-testid="route"
      data-missing={p.missing ? 'true' : 'false'}
      title={p.missing ? `${p.path} (ya no existe)` : p.path}
      onClick={(e) => p.onOpen(e.metaKey)}
      onContextMenu={(e) => {
        if (!p.onContextMenu) return
        e.preventDefault()
        p.onContextMenu(e.clientX, e.clientY)
      }}
    >
      <span className="route__color" style={{ background: p.color }} aria-hidden="true" />
      <span className="route__text">
        <span className="route__label">{p.label}</span>
        <span className="route__path">{p.displayPath}</span>
      </span>
      {p.meta && <span className="route__meta">{p.meta}</span>}
    </button>
  )
}
