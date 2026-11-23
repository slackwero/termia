// Cómo se muestra una línea con coincidencias: sin la sangría, recortada
// alrededor de la primera coincidencia si es muy larga, y partida en trozos
// con lo encontrado marcado. Todo es texto: nunca se arma HTML.

import { pairSafeCut } from '../../../../shared/surrogates'

export interface LineSegment {
  text: string
  hit: boolean
  // En un trozo marcado, el índice de su rango en el arreglo `ranges` recibido.
  range?: number
}

// Cuánto se deja a cada lado de la primera coincidencia al recortar.
const BEFORE = 12
const AFTER = 160
const ELLIPSIS = '…'

export function lineSegments(text: string, ranges: Array<[number, number]>): LineSegment[] {
  // Sin la sangría, los rangos se corren con ella.
  let start = text.length - text.trimStart().length
  let end = text.length
  const firstHit = ranges.find(([a, b]) => b > a)
  let head = ''
  let tail = ''
  if (firstHit && end - start > BEFORE + AFTER + (firstHit[1] - firstHit[0])) {
    const [cutStart, cutEnd] = pairSafeCut(text, Math.max(start, firstHit[0] - BEFORE), Math.min(end, firstHit[1] + AFTER))
    if (cutStart > start) head = ELLIPSIS
    if (cutEnd < end) tail = ELLIPSIS
    start = cutStart
    end = cutEnd
  }

  const out: LineSegment[] = []
  const push = (t: string, hit: boolean, range?: number): void => {
    if (t !== '') out.push(range === undefined ? { text: t, hit } : { text: t, hit, range })
  }
  let pos = start
  const ordered = ranges.map((r, i) => ({ r, i })).sort((x, y) => x.r[0] - y.r[0])
  for (const { r: [a, b], i } of ordered) {
    const from = Math.max(a, pos)
    const to = Math.min(b, end)
    if (to <= from) continue
    push(text.slice(pos, from), false)
    push(text.slice(from, to), true, i)
    pos = to
  }
  push(text.slice(pos, end), false)
  if (head !== '') {
    const first = out[0]
    if (first && !first.hit) out[0] = { text: head + first.text, hit: false }
    else out.unshift({ text: head, hit: false })
  }
  if (tail !== '') {
    const last = out[out.length - 1]
    if (last && !last.hit) out[out.length - 1] = { text: last.text + tail, hit: false }
    else out.push({ text: tail, hit: false })
  }
  return out
}
