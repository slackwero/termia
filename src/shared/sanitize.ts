// Secuencias ANSI: OSC (hasta BEL o ST), CSI y las de dos caracteres.
const ANSI = /\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)?|\x1b\[[0-?]*[ -/]*[@-~]|\x1b[@-Z\\-_]/g
// Controles C0 y C1 (y DEL), salvo salto de línea y tabulador, más los de
// dirección del texto (bidi) y los caracteres de ancho cero.
// eslint-disable-next-line no-control-regex
const CONTROL = /[\x00-\x08\x0b-\x1f\x7f-\x9f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g

// Limpia un texto que viene de afuera antes de mostrarlo o enviarlo: saca ANSI y
// caracteres de control, y lo corta en `max` puntos de código con «…».
export function cleanText(s: unknown, max: number): string {
  if (typeof s !== 'string') return ''
  const clean = s.replace(ANSI, '').replace(CONTROL, '')
  const points = Array.from(clean)
  return points.length > max ? points.slice(0, max).join('') + '…' : clean
}
