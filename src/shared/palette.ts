// Colores de proyecto. Todos con buen contraste sobre el fondo oscuro.
export const PALETTE = [
  '#79B8FF',
  '#C792EA',
  '#8BD17C',
  '#F2B366',
  '#F78FB3',
  '#4FD1C5',
  '#E6D36A',
  '#FF9E7A'
] as const

export type PaletteColor = (typeof PALETTE)[number]

export function isPaletteColor(value: unknown): value is PaletteColor {
  return typeof value === 'string' && (PALETTE as readonly string[]).includes(value)
}

// El color de un proyecto: el que eligió el usuario para esa ruta, o uno
// estable sacado del hash de la ruta de su raíz (FNV-1a de 32 bits).
export function colorForProject(root: string, overrides: Readonly<Record<string, PaletteColor>>): PaletteColor {
  const chosen = overrides[root]
  if (chosen) return chosen
  let hash = 0x811c9dc5
  for (let i = 0; i < root.length; i++) {
    hash ^= root.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return PALETTE[hash % PALETTE.length] as PaletteColor
}
