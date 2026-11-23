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

// Cómo se nombra cada color en los menús.
export const COLOR_NAMES: Record<PaletteColor, string> = {
  '#79B8FF': 'azul',
  '#C792EA': 'violeta',
  '#8BD17C': 'verde',
  '#F2B366': 'ámbar',
  '#F78FB3': 'rosa',
  '#4FD1C5': 'turquesa',
  '#E6D36A': 'amarillo',
  '#FF9E7A': 'coral'
}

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

function hashIndex(root: string): number {
  return PALETTE.indexOf(colorForProject(root, {}))
}

// Los colores de los proyectos abiertos, para que dos de ellos no compartan
// color mientras alcance la paleta. `roots` va en orden de prioridad: los que
// ya tenían color primero, para no cambiárselo. Los colores elegidos se
// reservan antes que nada; el resto conserva el que recordaba si está libre, o
// toma el de su hash, o el primer libre desde ahí. Sin libres, el del hash.
export function assignProjectColors(
  roots: readonly string[],
  overrides: Readonly<Record<string, PaletteColor>>,
  remembered: Readonly<Record<string, PaletteColor>>
): Record<string, PaletteColor> {
  const out: Record<string, PaletteColor> = {}
  const used = new Set<PaletteColor>()
  for (const root of roots) {
    const chosen = overrides[root]
    if (chosen) {
      out[root] = chosen
      used.add(chosen)
    }
  }
  for (const root of roots) {
    if (out[root]) continue
    const previous = remembered[root]
    let color: PaletteColor | undefined = previous && !used.has(previous) ? previous : undefined
    const start = hashIndex(root)
    for (let i = 0; !color && i < PALETTE.length; i++) {
      const candidate = PALETTE[(start + i) % PALETTE.length] as PaletteColor
      if (!used.has(candidate)) color = candidate
    }
    out[root] = color ?? (PALETTE[start] as PaletteColor)
    used.add(out[root])
  }
  return out
}
