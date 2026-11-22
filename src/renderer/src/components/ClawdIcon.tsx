// Clawd, la mascota de Claude Code, en los mismos píxeles de su pantalla de inicio.
// Allí cada píxel es un cuarto de carácter, el doble de alto que de ancho: por eso
// la cuadrícula de 16×5 se estira (24×15 por omisión). Toma el color del texto.
export function ClawdIcon(p: { className?: string; label?: string; width?: number; height?: number }): React.JSX.Element {
  return (
    <svg
      className={p.className}
      data-icon="clawd"
      role={p.label ? 'img' : undefined}
      aria-label={p.label}
      aria-hidden={p.label ? undefined : true}
      viewBox="1 0 16 5"
      width={p.width ?? 24}
      height={p.height ?? 15}
      preserveAspectRatio="none"
      shapeRendering="crispEdges"
    >
      <path
        fill="currentColor"
        d="M3 0h12v1H3zM3 1h2v1H3zM6 1h6v1H6zM13 1h2v1h-2zM1 2h16v1H1zM3 3h12v1H3zM4 4h1v1H4zM6 4h1v1H6zM11 4h1v1h-1zM13 4h1v1h-1z"
      />
    </svg>
  )
}
