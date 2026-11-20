// Dónde abrir un menú contextual para que no se salga de la ventana.
export function clampMenuPosition(o: {
  x: number
  y: number
  width: number
  height: number
  viewportWidth: number
  viewportHeight: number
  margin?: number
}): { left: number; top: number } {
  const margin = o.margin ?? 8
  const left = Math.max(margin, Math.min(o.x, o.viewportWidth - o.width - margin))
  const top = Math.max(margin, Math.min(o.y, o.viewportHeight - o.height - margin))
  return { left, top }
}
