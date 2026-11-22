import type { Text } from '@codemirror/state'
import type { EditorPosition } from '../state/store'

export interface CursorInfo {
  line: number
  col: number
}

// Las posiciones del documento que corresponden a una línea y unas columnas
// (desde 0, en unidades de JS). Lo que ya no existe se acota: el archivo pudo
// cambiar desde que se buscó.
export function rangeFor(doc: Text, at: EditorPosition): { anchor: number; head: number } {
  const line = doc.line(Math.min(Math.max(1, Math.trunc(at.line) || 1), doc.lines))
  const from = Math.min(Math.max(0, at.from ?? 0), line.length)
  const to = Math.min(Math.max(from, at.to ?? from), line.length)
  return { anchor: line.from + from, head: line.from + to }
}

// La línea y la columna de una posición, las dos desde 1, como en la barra de estado.
export function cursorAt(doc: Text, pos: number): CursorInfo {
  const line = doc.lineAt(pos)
  return { line: line.number, col: pos - line.from + 1 }
}
