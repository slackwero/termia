import type { EditorView } from '@codemirror/view'
import type { TextFormat } from '../../../shared/textFormat'
import type { EditorId } from '../state/store'
import type { CursorInfo } from './position'

// Los editores cargados, por pestaña. La vista los registra al leer su archivo
// y los suelta al cerrarse; el resto de la interfaz (guardar desde el menú, la
// barra de estado, la vigilancia de archivos, la búsqueda) los encuentra aquí.

export interface EditorEntry {
  view: EditorView
  // Cómo venía el archivo (BOM, saltos de línea, salto final), para guardarlo igual.
  format: TextFormat
  // El hash de lo que el editor sabe que hay en el disco: lo que leyó, lo que
  // guardó o el cambio de fuera que «Mantener el mío» acepta pisar; null si sabe
  // que el archivo se borró. Guardar exige encontrar eso en el disco, para no
  // pisar cambios ajenos.
  diskHash: string | null
  // Ante un cambio de fuera, el usuario eligió quedarse con su versión: el
  // próximo ⌘S la escribe, aunque la pestaña no tenga cambios.
  keepMine: boolean
}

type Saver = () => Promise<boolean>

const entries = new Map<EditorId, EditorEntry>()
const savers = new Map<EditorId, Saver>()
// El guardado en curso de cada editor: el siguiente espera a que termine, para
// no escribir con un hash que el primero está por cambiar.
const saving = new Map<EditorId, Promise<boolean>>()
// Editores a los que se pidió el foco antes de terminar de cargar.
const pendingFocus = new Set<EditorId>()
const listeners = new Set<() => void>()
let version = 0
const cursors = new Map<EditorId, CursorInfo>()
const cursorListeners = new Set<() => void>()

function notify(): void {
  version++
  for (const listener of listeners) listener()
}

function notifyCursor(): void {
  for (const listener of cursorListeners) listener()
}

// Registra un editor cargado y cómo se guarda. Devuelve cómo soltarlo.
export function registerEditor(id: EditorId, entry: EditorEntry, save: Saver): () => void {
  entries.set(id, entry)
  savers.set(id, save)
  notify()
  if (pendingFocus.delete(id)) entry.view.focus()
  return () => {
    if (entries.get(id) !== entry) return
    entries.delete(id)
    savers.delete(id)
    notify()
  }
}

// Olvida todo lo de una pestaña que se cerró, haya cargado su archivo o no.
export function forgetEditor(id: EditorId): void {
  pendingFocus.delete(id)
  saving.delete(id)
  if (cursors.delete(id)) notifyCursor()
}

export function getEditor(id: EditorId): EditorEntry | undefined {
  return entries.get(id)
}

// Le da el foco al editor; si todavía está cargando su archivo, al terminar.
export function focusEditor(id: EditorId): void {
  const entry = entries.get(id)
  if (entry) entry.view.focus()
  else pendingFocus.add(id)
}

// Guarda un editor, después de cualquier guardado suyo en curso. Nunca falla:
// un error es un guardado que no se hizo.
export function saveEditor(id: EditorId): Promise<boolean> {
  const previous = saving.get(id) ?? Promise.resolve(true)
  const next = previous.then(async () => {
    const save = savers.get(id)
    if (!save) return false
    try {
      return await save()
    } catch {
      return false
    }
  })
  saving.set(id, next)
  void next.then(() => {
    if (saving.get(id) === next) saving.delete(id)
  })
  return next
}

// El hash del disco que conoce el editor cambió (leyó, guardó, aceptó pisar un
// cambio de fuera o supo que el archivo se borró): la vigilancia de archivos se
// reenvía con él.
export function setDiskHash(id: EditorId, hash: string | null): void {
  const entry = entries.get(id)
  if (!entry || entry.diskHash === hash) return
  entry.diskHash = hash
  notify()
}

export function diskHashOf(id: EditorId): string | null {
  return entries.get(id)?.diskHash ?? null
}

// Cambia cada vez que se registra o se suelta un editor, o cambia un hash.
export function editorsVersion(): number {
  return version
}

export function subscribeEditors(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

// Comandos de CodeMirror que la barra de estado ofrece con un clic. Los entrega
// el editor al cargarse: así la barra no carga CodeMirror, que va en un archivo
// aparte para que la interfaz arranque sin él.
export interface EditorCommands {
  undo: (view: EditorView) => boolean
  openSearch: (view: EditorView) => boolean
}

let commands: EditorCommands | null = null

export function provideEditorCommands(c: EditorCommands): void {
  commands = c
}

// Deshace en un editor cargado. Sin archivo cargado no hace nada.
export function undoInEditor(id: EditorId): void {
  const entry = entries.get(id)
  if (entry && commands) commands.undo(entry.view)
}

// Abre la búsqueda dentro de un editor cargado, con el foco en su campo.
export function openSearchInEditor(id: EditorId): void {
  const entry = entries.get(id)
  if (entry && commands) commands.openSearch(entry.view)
}

// La posición del cursor de cada editor, para la barra de estado.
export function setCursor(id: EditorId, cursor: CursorInfo): void {
  cursors.set(id, cursor)
  notifyCursor()
}

export function cursorOf(id: EditorId): CursorInfo | null {
  return cursors.get(id) ?? null
}

export function subscribeCursor(listener: () => void): () => void {
  cursorListeners.add(listener)
  return () => {
    cursorListeners.delete(listener)
  }
}
