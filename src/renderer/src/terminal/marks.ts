import { parseOsc633 } from '../../../shared/osc'
import type { LoadedSecret } from '../state/consoleState'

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

const SECRET_NAME = /^[a-z0-9][a-z0-9._-]{0,63}$/
const SECRET_VARIABLE = /^[A-Z_][A-Z0-9_]{0,63}$/
const MAX_SECRETS = 32

// `data` es lo que va después de "633;": "S;<VAR>=<nombre>,…;<nonce>". Solo trae
// nombres, nunca valores. Una entrada inválida invalida la lista entera, y la
// interfaz se queda con lo que sabía.
export function parseSecretsMark(data: string, nonce: string): LoadedSecret[] | null {
  const suffix = `;${nonce}`
  if (!nonce || !data.startsWith('S;') || !data.endsWith(suffix)) return null
  const list = data.slice(2, -suffix.length)
  if (list === '') return []
  const entries = list.split(',')
  if (entries.length > MAX_SECRETS) return null
  const secrets: LoadedSecret[] = []
  for (const entry of entries) {
    const eq = entry.indexOf('=')
    const variable = entry.slice(0, eq)
    const name = entry.slice(eq + 1)
    if (eq === -1 || !SECRET_VARIABLE.test(variable) || !SECRET_NAME.test(name)) return null
    secrets.push({ variable, name })
  }
  return secrets
}
