// Secuencias OSC que emite la integración de shell. Cualquier programa que
// corra en la consola puede imprimirlas, así que su contenido no es confiable.

const CONTROL_CHARS = /[\u0000-\u001f\u007f]/

// OSC 7: la carpeta actual como URL file://<host><ruta>.
// `data` es lo que va después de "7;". Devuelve la ruta absoluta o null.
export function decodeOsc7(data: string): string | null {
  const prefix = 'file://'
  if (!data.startsWith(prefix)) return null
  const rest = data.slice(prefix.length)
  const slash = rest.indexOf('/')
  if (slash === -1) return null
  let path: string
  try {
    path = decodeURIComponent(rest.slice(slash))
  } catch {
    return null
  }
  if (!path.startsWith('/') || CONTROL_CHARS.test(path)) return null
  return path
}

export interface Osc633CommandLine {
  kind: 'E'
  commandLine: string
}

// OSC 633;E: la línea de comando que está por ejecutarse, con la convención
// de escape de VS Code: "\\" para la barra invertida y "\xHH" para ";" y los
// caracteres de control. `data` es lo que va después de "633;".
export function parseOsc633(data: string): Osc633CommandLine | null {
  if (!data.startsWith('E;')) return null
  return { kind: 'E', commandLine: unescapeValue(data.slice(2)) }
}

function unescapeValue(value: string): string {
  let out = ''
  for (let i = 0; i < value.length; i++) {
    const ch = value[i]
    if (ch === '\\') {
      const next = value[i + 1]
      if (next === '\\') {
        out += '\\'
        i += 1
        continue
      }
      const hex = value.slice(i + 2, i + 4)
      if (next === 'x' && /^[0-9a-fA-F]{2}$/.test(hex)) {
        out += String.fromCharCode(parseInt(hex, 16))
        i += 3
        continue
      }
    }
    out += ch
  }
  return out
}
