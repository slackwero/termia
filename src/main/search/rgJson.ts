import type { SearchFile, SearchMatch } from '../../shared/search'

// Una línea más larga que esto se recorta alrededor de la primera coincidencia.
const MAX_LINE = 300
// Cuánto texto se deja antes de la primera coincidencia al recortar.
const CONTEXT_BEFORE = 80
const ELLIPSIS = '…'

interface RgText {
  text?: string
  bytes?: string
}

// Bytes originales de un texto de rg: `text` ya es UTF-8 válido; `bytes` viene en
// base64 cuando la ruta o la línea no son UTF-8 válido.
function rawBytes(t: RgText | undefined): Buffer | null {
  if (!t) return null
  if (typeof t.text === 'string') return Buffer.from(t.text, 'utf8')
  if (typeof t.bytes === 'string') return Buffer.from(t.bytes, 'base64')
  return null
}

// Decodifica los bytes de una línea y, en la misma pasada, traduce a índices de
// JS (UTF-16) los desplazamientos en bytes que dio rg. El texto se arma por
// tramos entre desplazamientos, así que cada índice cuadra con el texto mostrado
// aunque haya bytes inválidos (que se vuelven U+FFFD). Es lineal en el tamaño de
// la línea, sin importar cuántas coincidencias tenga.
function decodeWithOffsets(buf: Buffer, offsets: number[]): { text: string; index: Map<number, number> } {
  const cortes = [...new Set(offsets.map((o) => Math.max(0, Math.min(o, buf.length))))].sort((a, b) => a - b)
  const index = new Map<number, number>()
  let text = ''
  let prev = 0
  for (const c of cortes) {
    text += buf.toString('utf8', prev, c)
    index.set(c, text.length)
    prev = c
  }
  text += buf.toString('utf8', prev)
  return { text, index }
}

function trim(text: string, ranges: Array<[number, number]>): { text: string; ranges: Array<[number, number]> } {
  if (text.length <= MAX_LINE) return { text, ranges }
  const first = ranges[0]?.[0] ?? 0
  const from = Math.max(0, Math.min(first - CONTEXT_BEFORE, text.length - MAX_LINE))
  const to = Math.min(text.length, from + MAX_LINE)
  const prefix = from > 0 ? ELLIPSIS : ''
  const suffix = to < text.length ? ELLIPSIS : ''
  const visible = text.slice(from, to)
  const shifted: Array<[number, number]> = []
  for (const [a, b] of ranges) {
    // Lo que queda fuera de la ventana se descarta; lo que la cruza se acorta.
    if (b <= from || a >= to) continue
    shifted.push([Math.max(a, from) - from + prefix.length, Math.min(b, to) - from + prefix.length])
  }
  return { text: prefix + visible + suffix, ranges: shifted }
}

export interface RgJsonResult {
  files: SearchFile[]
  // Coincidencias leídas, también las que no se guardaron.
  total: number
  truncated: boolean
}

// Convierte, línea a línea, la salida `--json` de ripgrep en coincidencias por
// archivo. El tope cuenta coincidencias (no líneas): se guardan las primeras
// `limit` y la línea que lo cruza conserva solo las que caben. `total` cuenta
// todas las que se leyeron.
export class RgJsonCollector {
  private readonly byFile = new Map<string, SearchFile>()
  private readonly files: SearchFile[] = []
  private total = 0
  private kept = 0

  constructor(private readonly limit: number) {}

  // Ya se leyeron más coincidencias de las que se guardan.
  get full(): boolean {
    return this.total > this.limit
  }

  push(raw: string): void {
    let ev: { type?: string; data?: Record<string, unknown> }
    try {
      ev = JSON.parse(raw)
    } catch {
      return // una línea cortada al matar el proceso
    }
    if (ev.type !== 'match' || !ev.data) return
    const pathBytes = rawBytes(ev.data.path as RgText | undefined)
    const lineBytes = rawBytes(ev.data.lines as RgText | undefined)
    const lineNumber = ev.data.line_number
    if (pathBytes === null || lineBytes === null || typeof lineNumber !== 'number') return
    const subs = Array.isArray(ev.data.submatches) ? (ev.data.submatches as Array<{ start: number; end: number }>) : []
    const validos = subs.filter((x) => typeof x?.start === 'number' && typeof x?.end === 'number')
    // Una línea sin rangos válidos cuenta como una coincidencia.
    const count = Math.max(1, validos.length)
    this.total += count
    const room = this.limit - this.kept
    if (room <= 0) return
    const hits = Math.min(count, room)
    this.kept += hits
    this.add(pathBytes.toString('utf8'), lineNumber, lineBytes, validos.slice(0, room), hits)
  }

  result(): RgJsonResult {
    return { files: this.files, total: this.total, truncated: this.full }
  }

  private add(path: string, lineNumber: number, lineBytes: Buffer, validos: Array<{ start: number; end: number }>, hits: number): void {
    const { text: lineText, index } = decodeWithOffsets(lineBytes, validos.flatMap((x) => [x.start, x.end]))
    const clean = lineText.replace(/\r?\n$/, '')
    const ranges: Array<[number, number]> = []
    for (const sm of validos) {
      const a = index.get(Math.max(0, Math.min(sm.start, lineBytes.length))) ?? 0
      const b = index.get(Math.max(0, Math.min(sm.end, lineBytes.length))) ?? 0
      if (a < clean.length) ranges.push([a, Math.min(b, clean.length)])
    }
    const t = trim(clean, ranges)
    // Lo que se selecciona al abrir: la primera coincidencia no vacía (o la
    // primera), con sus columnas en la línea completa, antes del recorte.
    const target = validos.find((x) => x.end > x.start) ?? validos[0]
    let columns: [number, number] | null = null
    if (target) {
      const a = index.get(Math.max(0, Math.min(target.start, lineBytes.length))) ?? 0
      const b = index.get(Math.max(0, Math.min(target.end, lineBytes.length))) ?? 0
      columns = [Math.min(a, clean.length), Math.min(b, clean.length)]
    }
    const match: SearchMatch = { line: lineNumber, text: t.text, ranges: t.ranges, hits, columns }

    const rel = path.replace(/^\.\//, '')
    let file = this.byFile.get(rel)
    if (!file) {
      file = { rel, matches: [] }
      this.byFile.set(rel, file)
      this.files.push(file)
    }
    file.matches.push(match)
  }
}

// Todas las líneas de una vez (para las pruebas y para quien ya las tiene).
export function parseRgJson(lines: string[], limit: number): RgJsonResult {
  const c = new RgJsonCollector(limit)
  for (const raw of lines) c.push(raw)
  return c.result()
}
