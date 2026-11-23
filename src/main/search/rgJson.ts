import { pairSafeCut } from '../../shared/surrogates'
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

// Decodifica los bytes de un tramo de línea y, en la misma pasada, traduce a índices de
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

// Una unidad de JS (UTF-16) ocupa en UTF-8 entre 1 y 3 bytes: un carácter de 4
// bytes son dos unidades y cada byte inválido se vuelve una sola U+FFFD. Con
// eso se elige un tramo de bytes que seguro contiene la ventana que se muestra.
const MAX_BYTES_PER_UNIT = 3
// Margen para no empezar ni terminar a mitad de un carácter.
const CHAR_MARGIN = 3

interface Sub {
  start: number
  end: number
}

// El texto que se muestra de una línea y sus rangos: la línea entera si es
// corta o, si no, MAX_LINE unidades alrededor de la primera coincidencia. Solo
// se decodifica el tramo de bytes que contiene esa ventana y solo se procesan
// las coincidencias que caen en él: el costo no depende del largo de la línea.
function visibleLine(buf: Buffer, end: number, subs: Sub[]): { text: string; ranges: Array<[number, number]>; sources: Sub[] } {
  const clamp = (o: number): number => Math.max(0, Math.min(o, end))
  // Lo que empieza en el final de la línea (o después) no se ve.
  const visibles = subs.filter((x) => clamp(x.start) < end)
  const b0 = visibles[0] ? clamp(visibles[0].start) : 0
  let from = Math.max(0, Math.min(b0 - CONTEXT_BEFORE * MAX_BYTES_PER_UNIT, end - MAX_LINE * MAX_BYTES_PER_UNIT) - CHAR_MARGIN)
  for (let i = 0; i < CHAR_MARGIN && from > 0 && from < b0 && (buf[from]! & 0xc0) === 0x80; i++) from++
  const to = Math.min(end, b0 + MAX_LINE * MAX_BYTES_PER_UNIT + CHAR_MARGIN)
  const whole = from === 0 && to === end
  const tramo = whole ? visibles : visibles.filter((x) => clamp(x.end) > from && clamp(x.start) < to)

  const rel = (o: number): number => Math.max(0, Math.min(clamp(o), to) - from)
  const { text, index } = decodeWithOffsets(buf.subarray(from, to), [rel(b0), ...tramo.flatMap((x) => [rel(x.start), rel(x.end)])])
  const at = (o: number): number => index.get(rel(o)) ?? 0
  const ranges = tramo.map((x): [number, number] => [at(x.start), at(x.end)])
  if (whole && text.length <= MAX_LINE) return { text, ranges, sources: tramo }

  const first = at(b0)
  const rawFrom = Math.max(0, Math.min(first - CONTEXT_BEFORE, text.length - MAX_LINE))
  const [winFrom, winTo] = pairSafeCut(text, rawFrom, Math.min(text.length, rawFrom + MAX_LINE))
  const prefix = from > 0 || winFrom > 0 ? ELLIPSIS : ''
  const suffix = to < end || winTo < text.length ? ELLIPSIS : ''
  const shifted: Array<[number, number]> = []
  const sources: Sub[] = []
  ranges.forEach(([a, b], i) => {
    // Lo que queda fuera de la ventana se descarta; lo que la cruza se acorta.
    if (b <= winFrom || a >= winTo) return
    shifted.push([Math.max(a, winFrom) - winFrom + prefix.length, Math.min(b, winTo) - winFrom + prefix.length])
    sources.push(tramo[i]!)
  })
  return { text: prefix + text.slice(winFrom, winTo) + suffix, ranges: shifted, sources }
}

// Las columnas (unidades de JS, sobre la línea completa) de cada coincidencia, en
// una sola pasada: se decodifica solo lo que hay entre una y otra, así el costo
// no crece con el largo de la línea por cada coincidencia.
function columnsOf(buf: Buffer, end: number, subs: Sub[]): Array<[number, number]> {
  const clamp = (o: number): number => Math.max(0, Math.min(o, end))
  const out: Array<[number, number]> = []
  let bytePos = 0
  let col = 0
  for (const x of subs) {
    const a = clamp(x.start)
    const b = Math.max(a, clamp(x.end))
    if (a < bytePos) {
      // Fuera de orden o solapada (rg no las da así): se calcula desde el inicio.
      const c = buf.toString('utf8', 0, a).length
      out.push([c, c + buf.toString('utf8', a, b).length])
      continue
    }
    col += buf.toString('utf8', bytePos, a).length
    const len = buf.toString('utf8', a, b).length
    out.push([col, col + len])
    col += len
    bytePos = b
  }
  return out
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
    const validos: Sub[] = subs.filter((x) => typeof x?.start === 'number' && typeof x?.end === 'number')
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

  private add(path: string, lineNumber: number, lineBytes: Buffer, validos: Sub[], hits: number): void {
    // Sin el salto de línea final (\n o \r\n).
    let end = lineBytes.length
    if (end > 0 && lineBytes[end - 1] === 0x0a) {
      end--
      if (end > 0 && lineBytes[end - 1] === 0x0d) end--
    }
    const t = visibleLine(lineBytes, end, validos)
    // Lo que se selecciona al abrir: la primera coincidencia no vacía (o la
    // primera), con sus columnas en la línea completa, antes del recorte.
    const target = validos.find((x) => x.end > x.start) ?? validos[0]
    let columns: [number, number] | null = null
    if (target) {
      const a = Math.max(0, Math.min(target.start, end))
      const b = Math.max(a, Math.min(target.end, end))
      const col = lineBytes.toString('utf8', 0, a).length
      columns = [col, col + lineBytes.toString('utf8', a, b).length]
    }
    const match: SearchMatch = { line: lineNumber, text: t.text, ranges: t.ranges, rangeColumns: columnsOf(lineBytes, end, t.sources), hits, columns }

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
