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

function decode(t: RgText | undefined): string | null {
  if (!t) return null
  if (typeof t.text === 'string') return t.text
  if (typeof t.bytes === 'string') return Buffer.from(t.bytes, 'base64').toString('utf8')
  return null
}

// Índice de JS (UTF-16) que corresponde a un desplazamiento en bytes de UTF-8.
function jsIndex(buf: Buffer, byteOffset: number): number {
  return buf.subarray(0, Math.min(byteOffset, buf.length)).toString('utf8').length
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

// Convierte las líneas `--json` de ripgrep en coincidencias por archivo. Cuenta
// todas las que lee en `total`, pero conserva solo las primeras `limit`.
export function parseRgJson(lines: string[], limit: number): { files: SearchFile[]; total: number; truncated: boolean } {
  const byFile = new Map<string, SearchFile>()
  const files: SearchFile[] = []
  let total = 0
  for (const raw of lines) {
    let ev: { type?: string; data?: Record<string, unknown> }
    try {
      ev = JSON.parse(raw)
    } catch {
      continue // una línea cortada al matar el proceso
    }
    if (ev.type !== 'match' || !ev.data) continue
    const path = decode(ev.data.path as RgText | undefined)
    const lineText = decode(ev.data.lines as RgText | undefined)
    const lineNumber = ev.data.line_number
    if (path === null || lineText === null || typeof lineNumber !== 'number') continue
    total++
    if (total > limit) continue

    const clean = lineText.replace(/\r?\n$/, '')
    const buf = Buffer.from(lineText, 'utf8')
    const subs = Array.isArray(ev.data.submatches) ? (ev.data.submatches as Array<{ start: number; end: number }>) : []
    const ranges: Array<[number, number]> = []
    for (const s of subs) {
      if (typeof s.start !== 'number' || typeof s.end !== 'number') continue
      const a = jsIndex(buf, s.start)
      const b = jsIndex(buf, s.end)
      if (a < clean.length) ranges.push([a, Math.min(b, clean.length)])
    }
    const t = trim(clean, ranges)
    const match: SearchMatch = { line: lineNumber, text: t.text, ranges: t.ranges }

    const rel = path.replace(/^\.\//, '')
    let file = byFile.get(rel)
    if (!file) {
      file = { rel, matches: [] }
      byFile.set(rel, file)
      files.push(file)
    }
    file.matches.push(match)
  }
  return { files, total, truncated: total > limit }
}
