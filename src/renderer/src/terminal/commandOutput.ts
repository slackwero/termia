import type { ConsoleId } from '../../../shared/types'

// Lo mínimo del búfer de xterm.js que hace falta para leer la salida de un comando.
export interface BufferLike {
  length: number
  getLine(i: number): { isWrapped: boolean; translateToString(trimRight: boolean): string } | undefined
}

const MAX_LINES = 200
const MAX_CHARS = 12_000

// Lee las líneas del búfer entre startLine y endLine (las dos incluidas). Las
// líneas que xterm.js cortó por el ancho de la pantalla (isWrapped) se juntan
// con la anterior, sin salto. Quita las líneas vacías del final y se queda con
// las últimas maxLines líneas y los últimos maxChars caracteres.
export function readCommandOutput(
  buffer: BufferLike,
  startLine: number,
  endLine: number,
  maxLines = MAX_LINES,
  maxChars = MAX_CHARS
): string {
  if (startLine < 0 || endLine < startLine) return ''
  const last = Math.min(endLine, buffer.length - 1)
  // Solo se necesitan las últimas maxLines líneas: se empieza unas 2*maxLines
  // antes del final (hay líneas vacías y cortadas) y se retrocede mientras la
  // primera continúe a la anterior. El trabajo no crece con el tamaño de la salida.
  let first = Math.max(startLine, last - maxLines * 2)
  while (first > startLine && buffer.getLine(first)?.isWrapped === true) first--
  const raw: NonNullable<ReturnType<BufferLike['getLine']>>[] = []
  for (let i = first; i <= last; i++) {
    const line = buffer.getLine(i)
    if (line) raw.push(line)
  }
  const lines: string[] = []
  raw.forEach((line, k) => {
    // Si la línea siguiente continúa esta, los espacios del final son parte del texto.
    const text = line.translateToString(raw[k + 1]?.isWrapped !== true)
    if (line.isWrapped && lines.length > 0) lines[lines.length - 1] += text
    else lines.push(text)
  })
  while (lines.length > 0 && lines[lines.length - 1]!.trim() === '') lines.pop()
  const joined = lines.slice(-maxLines).join('\n')
  return joined.length > maxChars ? joined.slice(-maxChars) : joined
}

// La salida del último comando de cada consola. Vive fuera de React: puede ser
// grande y no debe provocar renders.
const lastOutputs = new Map<ConsoleId, string>()

export function setLastOutput(id: ConsoleId, text: string | null): void {
  if (text === null) lastOutputs.delete(id)
  else lastOutputs.set(id, text)
}

export function getLastOutput(id: ConsoleId): string | null {
  return lastOutputs.get(id) ?? null
}

export function dropLastOutput(id: ConsoleId): void {
  lastOutputs.delete(id)
}
