import { parseOsc633 } from '../../../shared/osc'

// Las marcas de la integración llevan al final el nonce de su consola. Cualquier
// programa puede imprimir un OSC 133 o 633; sin el nonce, no cuenta.

export type MarkEvent = { type: 'promptStart' } | { type: 'commandStart' } | { type: 'commandEnd'; exitCode: number }

// `data` es lo que va después de "133;": "A;<nonce>", "C;<nonce>" o "D;<n>;<nonce>".
export function parseMark(data: string, nonce: string): MarkEvent | null {
  if (!nonce) return null
  const parts = data.split(';')
  if (parts.length < 2 || parts[parts.length - 1] !== nonce) return null
  switch (parts[0]) {
    case 'A':
      return parts.length === 2 ? { type: 'promptStart' } : null
    case 'C':
      return parts.length === 2 ? { type: 'commandStart' } : null
    case 'D': {
      if (parts.length !== 3) return null
      const code = Number.parseInt(parts[1] ?? '', 10)
      return { type: 'commandEnd', exitCode: Number.isFinite(code) ? code : 0 }
    }
    default:
      return null
  }
}

// `data` es lo que va después de "633;": "E;<línea escapada>;<nonce>". La línea
// escapada nunca trae ";" sin escapar, así que el nonce es lo último.
export function parseCommandLine(data: string, nonce: string): string | null {
  const suffix = `;${nonce}`
  if (!nonce || !data.endsWith(suffix)) return null
  return parseOsc633(data.slice(0, -suffix.length))?.commandLine ?? null
}
