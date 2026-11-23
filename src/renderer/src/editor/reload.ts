import { ChangeSet, EditorSelection, Text } from '@codemirror/state'

// Qué hace un editor abierto cuando su archivo cambia fuera de TermIA (Claude,
// la consola u otro programa). Nunca pisa en silencio: solo se recarga solo si
// no hay nada que perder.

export type OnChangeDecision = 'reload' | 'banner-changed' | 'banner-deleted' | 'ignore'

// `dirty`: el editor tiene cambios sin guardar. `keepMine`: ante un cambio de
// fuera, el usuario eligió quedarse con su versión. `diskHash`: lo que el
// editor sabe que hay en el disco (null si sabe que el archivo se borró).
// `e.hash` es el hash nuevo del disco, o null si el archivo ya no existe.
export function decideOnChange(
  s: { dirty: boolean; keepMine: boolean; diskHash: string | null },
  e: { hash: string | null }
): OnChangeDecision {
  // Lo que el editor ya conoce: su propio guardado (el aviso puede llegar antes
  // de que la vigilancia sepa el hash nuevo) o el cambio que se aceptó pisar.
  if (e.hash === s.diskHash) return 'ignore'
  if (e.hash === null) return 'banner-deleted'
  // Con «Mantener el mío», un cambio nuevo también se avisa: recargar en
  // silencio desharía lo que el usuario decidió.
  if (s.dirty || s.keepMine) return 'banner-changed'
  return 'reload'
}

// La pestaña tiene algo sin guardar si su texto difiere del que conoce del
// disco o si el archivo se borró (`diskHash` nulo): ahí el texto solo vive en
// el editor, así que cerrarla o salir de TermIA pregunta antes.
export function isTabDirty(textChanged: boolean, diskHash: string | null): boolean {
  return textChanged || diskHash === null
}

const toText = (text: string): Text => Text.of(text.split('\n'))

// La misma línea y columna en el texto nuevo, acotadas a su largo.
function remapPos(oldDoc: Text, newDoc: Text, pos: number): number {
  const line = oldDoc.lineAt(pos)
  const target = newDoc.line(Math.min(line.number, newDoc.lines))
  return target.from + Math.min(pos - line.from, target.length)
}

// Lleva cada cursor y selección al texto nuevo a través del cambio mínimo (el
// mismo que aplica la recarga): fuera de lo que cambió, siguen al mismo texto,
// igual que el desplazamiento, así que si Claude inserta o borra líneas arriba
// el cursor no salta a otra línea. Dentro de lo que cambió no hay «el mismo
// texto»: queda en su línea y columna, sin salir de lo cambiado. Se conserva
// cuál es la selección principal.
export function remapSelection(oldText: string, newText: string, sel: EditorSelection): EditorSelection {
  const change = replacementFor(oldText, newText)
  const changes = ChangeSet.of(change, oldText.length)
  const oldDoc = toText(oldText)
  const newDoc = toText(newText)
  const end = change.from + change.insert.length
  const map = (pos: number): number => {
    if (pos > change.from && pos < change.to) return Math.min(Math.max(remapPos(oldDoc, newDoc, pos), change.from), end)
    // Justo donde se insertó algo, un cursor al principio de su línea sigue a
    // esa línea: lo insertado queda antes. En otro lugar de la línea, queda antes de lo insertado.
    const atLineStart = change.from === change.to && pos === change.from && oldDoc.lineAt(pos).from === pos
    return changes.mapPos(pos, atLineStart ? 1 : -1)
  }
  const ranges = sel.ranges.map((r) => EditorSelection.range(map(r.anchor), map(r.head)))
  return EditorSelection.create(ranges, sel.mainIndex)
}

const isHigh = (code: number): boolean => code >= 0xd800 && code <= 0xdbff
const isLow = (code: number): boolean => code >= 0xdc00 && code <= 0xdfff

// El cambio mínimo que lleva del texto viejo al nuevo: se reemplaza solo lo
// que difiere entre el principio y el final comunes. Así lo que no cambió no
// se mueve y el desplazamiento del editor se queda donde estaba.
export function replacementFor(oldText: string, newText: string): { from: number; to: number; insert: string } {
  const max = Math.min(oldText.length, newText.length)
  let start = 0
  while (start < max && oldText.charCodeAt(start) === newText.charCodeAt(start)) start++
  // No se corta un carácter de dos unidades (un emoji) por la mitad.
  if (start > 0 && isHigh(oldText.charCodeAt(start - 1))) start--
  let end = 0
  while (end < max - start && oldText.charCodeAt(oldText.length - 1 - end) === newText.charCodeAt(newText.length - 1 - end)) end++
  if (end > 0 && isLow(oldText.charCodeAt(oldText.length - end))) end--
  return { from: start, to: oldText.length - end, insert: newText.slice(start, newText.length - end) }
}
