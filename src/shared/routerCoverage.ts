import type { RouterRule } from './ports'

// Qué reglas del router cubren un puerto externo. Lo usan la interfaz (para avisar
// antes de confirmar) y el proceso principal (que lo vuelve a comprobar): una sola
// definición para que no se desacoplen.
//
// Cubre la regla de ese mismo puerto o la de un rango que lo incluye. Una regla
// cuyo puerto externo no se entiende solo cuenta si es protegida: ante la duda,
// una protegida se da por cubierta.
export function coveringRules(port: number, rules: RouterRule[]): RouterRule[] {
  return rules.filter((r) => {
    if (r.externalPort !== null) return r.externalPort === port
    const m = /^(\d{1,5}):(\d{1,5})$/.exec(r.external)
    if (!m) return r.protected
    return Number(m[1]) <= port && port <= Number(m[2])
  })
}

export function protectedCovers(port: number, rules: RouterRule[]): boolean {
  return coveringRules(port, rules).some((r) => r.protected)
}
