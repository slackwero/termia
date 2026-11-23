import { isolateHistory } from '@codemirror/commands'
import { Text, type EditorState, type TransactionSpec } from '@codemirror/state'
import { MAX_EDIT_BYTES, type FileRead, type FileWrite } from '../../../shared/files'
import { joinFormat, splitFormat, type TextFormat } from '../../../shared/textFormat'
import { decideOnChange, isTabDirty, remapSelection, replacementFor, type OnChangeDecision } from './reload'

// Lo que pasa entre un editor abierto y su archivo en el disco: guardar sin
// pisar, recargar con los cambios de fuera y los avisos de ambas cosas. La vista
// (EditorView.tsx) solo dibuja lo que esto decide; así se puede probar sin DOM.

const SAVE_FAILED = 'No se pudo guardar el archivo.'
const RELOAD_FAILED = 'No se pudo recargar el archivo.'

// Un conflicto no llega aquí: se muestra con el aviso de los cambios de fuera.
// «Sin acceso» es también lo que responde el disco cuando la carpeta del
// archivo ya no existe: el aviso nombra las dos cosas.
function saveFailure(r: Exclude<FileWrite, { status: 'saved' | 'conflict' }>): string {
  switch (r.status) {
    case 'not-allowed':
      return 'No se guardó: la carpeta de este archivo ya no existe o TermIA ya no tiene acceso a ella.'
    case 'read-only':
      return 'El archivo es de solo lectura.'
    case 'error':
      return SAVE_FAILED
  }
}

// Por qué no se pudo traer al editor lo que hay en el disco.
function reloadFailure(r: Exclude<FileRead, { status: 'ok' | 'missing' }>): string {
  switch (r.status) {
    case 'too-big':
      return 'El archivo cambió en el disco y ahora pesa más de 2 MB: no se recarga en TermIA.'
    case 'binary':
      return 'El archivo cambió en el disco y ya no es texto UTF-8: no se recarga en TermIA.'
    case 'not-allowed':
      return 'No se pudo recargar: la carpeta de este archivo ya no existe o TermIA ya no tiene acceso a ella.'
    case 'unreadable':
      return RELOAD_FAILED
  }
}

// Un cambio de fuera que el editor no aplicó solo, porque había algo que
// perder: el archivo cambió (con el hash nuevo, el que «Mantener el mío» acepta
// pisar) o se borró.
export type Outside = { kind: 'changed'; hash: string } | { kind: 'deleted' }

// Lo que se muestra sobre el editor: un aviso de algo que falló y el aviso de
// un cambio de fuera.
export interface SessionUi {
  notice: string | null
  outside: Outside | null
}

export interface SessionDeps {
  root: string
  rel: string
  // Lo que se usa de la vista de CodeMirror: su estado y cómo cambiarlo.
  view: { readonly state: EditorState; dispatch(spec: TransactionSpec): void }
  // El texto que está en el disco al abrir: si el editor tiene otro, hay cambios sin guardar.
  saved: Text
  // Cómo venía el archivo, lo que el editor sabe del disco y si se eligió «Mantener el mío».
  entry: { format: TextFormat; diskHash: string | null; keepMine: boolean }
  files: {
    read(root: string, rel: string): Promise<FileRead>
    write(root: string, rel: string, text: string, expectedHash: string | null): Promise<FileWrite>
  }
  // El hash del disco que conoce el editor cambió (lo anota el registro).
  setDiskHash(hash: string | null): void
  // La pestaña tiene o no cambios sin guardar.
  setDirty(dirty: boolean): void
  // Los avisos cambiaron: la vista los dibuja.
  render(ui: SessionUi): void
}

export interface EditorSession {
  // Guarda lo que muestra el editor. Devuelve si se guardó.
  save(): Promise<boolean>
  // La vigilancia avisó que el archivo cambió (hash nuevo) o se borró (null).
  fileChanged(hash: string | null): void
  // El botón Recargar: descarta lo del editor y trae lo del disco.
  reload(): void
  // El botón «Mantener el mío»: el próximo ⌘S guarda la versión del editor encima de esta del disco.
  keepMine(hash: string): void
  // El ✕ del aviso.
  dismissNotice(): void
  // El texto del editor cambió.
  docChanged(): void
  // La pestaña se cerró: lo que llegue después no se aplica.
  dispose(): void
}

export function createEditorSession(deps: SessionDeps): EditorSession {
  const { root, rel, view, entry, files } = deps
  let saved = deps.saved
  let alive = true
  // Cada aviso es un objeto propio: guardar compara si es el mismo que había al
  // empezar, aunque otro tenga el mismo texto.
  let notice: { text: string } | null = null
  let outside: Outside | null = null

  const render = (): void => {
    if (alive) deps.render({ notice: notice?.text ?? null, outside })
  }
  const setNotice = (text: string | null): void => {
    notice = text === null ? null : { text }
    render()
  }
  const setOutside = (next: Outside | null): void => {
    outside = next
    render()
  }

  // Cambios de fuera: el archivo cambió o se borró sin pasar por TermIA.
  const decide = (hash: string | null): OnChangeDecision =>
    decideOnChange({ dirty: !view.state.doc.eq(saved), keepMine: entry.keepMine, diskHash: entry.diskHash }, { hash })

  // Lo que no es recargar: avisar o, si el disco volvió a lo que el editor
  // conoce, quitar el aviso de un cambio que ya no está.
  const show = (d: Exclude<OnChangeDecision, 'reload'>, hash: string | null): void => {
    if (d === 'banner-deleted') {
      // ⌘S lo vuelve a crear: se escribe esperando que el archivo no exista.
      // Mientras tanto el texto solo vive en el editor: cuenta como sin guardar.
      deps.setDiskHash(null)
      deps.setDirty(true)
      setOutside({ kind: 'deleted' })
    } else if (d === 'banner-changed' && hash !== null) {
      setOutside({ kind: 'changed', hash })
    } else if (d === 'ignore') {
      if (outside?.kind === 'changed') setOutside(null)
    }
  }

  const save = async (): Promise<boolean> => {
    const doc = view.state.doc
    // Sin cambios no se escribe: un archivo que no se tocó nunca se reescribe.
    // Salvo con «Mantener el mío» o con el archivo borrado: ahí ⌘S escribe
    // lo que muestra el editor, aunque sea lo último que se leyó.
    if (doc.eq(saved) && !entry.keepMine && entry.diskHash !== null) return true
    const out = joinFormat(doc.toString(), entry.format)
    if (new TextEncoder().encode(out).length > MAX_EDIT_BYTES) {
      setNotice('No se guardó: el archivo pasaría de 2 MB, lo máximo que se edita en TermIA.')
      return false
    }
    // Lo que se ve al empezar: es lo único que este guardado puede dar por resuelto.
    const noticeAtStart = notice
    const outsideAtStart = outside
    let result: FileWrite
    try {
      // Se escribe solo si el disco sigue con lo que el editor conoce. Con
      // «Mantener el mío», diskHash es el del cambio de fuera que se acepta
      // pisar; con el archivo borrado es null: se escribe solo si sigue sin existir.
      result = await files.write(root, rel, out, entry.diskHash)
    } catch {
      setNotice(SAVE_FAILED)
      return false
    }
    if (result.status === 'conflict') {
      // El disco cambió y el aviso todavía no llegaba: no se pisa, se avisa.
      if (alive) show(result.diskHash === null ? 'banner-deleted' : 'banner-changed', result.diskHash)
      return false
    }
    if (result.status !== 'saved') {
      setNotice(saveFailure(result))
      return false
    }
    saved = doc
    entry.keepMine = false
    // Un aviso de borrado que llegó mientras se guardaba es más nuevo que este
    // guardado: el archivo ya no está. Se queda como lo dejó el aviso (sin hash
    // del disco y sin guardar), así ⌘S lo vuelve a crear y cerrar pregunta.
    const deletedMeanwhile = outside !== outsideAtStart && outside?.kind === 'deleted'
    if (!deletedMeanwhile) deps.setDiskHash(result.hash)
    if (alive) {
      // Lo escrito mientras se guardaba sigue sin guardar.
      deps.setDirty(deletedMeanwhile || !view.state.doc.eq(doc))
      // Se quitan los avisos que había al empezar. Uno que llegó mientras se
      // guardaba (una recarga que falló, un cambio de fuera posterior) sigue a
      // la vista; el de un cambio que es este mismo guardado ya no dice nada.
      if (notice === noticeAtStart) notice = null
      if (outside === outsideAtStart || (outside?.kind === 'changed' && outside.hash === result.hash)) outside = null
      render()
    }
    return true
  }

  // Pone en el editor lo que hay en el disco. Solo cambia lo distinto, así
  // el desplazamiento no se mueve y el cursor sigue al mismo texto (ver
  // remapSelection). Es un paso propio del historial: ⌘Z lo deshace.
  const applyDisk = (raw: string, hash: string): void => {
    const { text, ...format } = splitFormat(raw)
    const old = view.state.doc.toString()
    // Antes del cambio, para que la pestaña no se marque sucia ni por un momento.
    saved = Text.of(text.split('\n'))
    view.dispatch({
      changes: replacementFor(old, text),
      selection: remapSelection(old, text, view.state.selection),
      annotations: isolateHistory.of('full')
    })
    entry.format = format
    entry.keepMine = false
    deps.setDiskHash(hash)
    deps.setDirty(!view.state.doc.eq(saved))
    setOutside(null)
  }

  // Lee el disco y lo trae al editor. Con `discard` (el texto del editor al
  // hacer clic en Recargar) se descarta ese texto; si no, o si el usuario
  // escribió algo mientras se leía, se vuelve a decidir con lo leído: lo que
  // no se vio al hacer clic no se pierde. Manda la lectura más nueva.
  let reading = 0
  let readInFlight = false
  let discardFrom: Text | null = null
  const reloadFromDisk = async (discard: Text | null): Promise<void> => {
    const n = ++reading
    readInFlight = true
    if (discard) discardFrom = discard
    let r: FileRead | null
    try {
      r = await files.read(root, rel)
    } catch {
      r = null
    }
    if (!alive || n !== reading) return
    readInFlight = false
    const force = discardFrom !== null && view.state.doc.eq(discardFrom)
    discardFrom = null
    if (r === null) {
      setNotice(RELOAD_FAILED)
    } else if (r.status === 'missing') {
      show('banner-deleted', null)
    } else if (r.status !== 'ok') {
      setNotice(reloadFailure(r))
    } else {
      const d = force ? 'reload' : decide(r.hash)
      if (d === 'reload') applyDisk(r.text, r.hash)
      else show(d, r.hash)
    }
  }

  return {
    save,

    fileChanged(hash) {
      if (!alive) return
      const d = decide(hash)
      // Con una lectura en curso se vuelve a leer, para no quedarse con una
      // versión anterior a este cambio: decide lo que se lea.
      if (d === 'reload' || readInFlight) void reloadFromDisk(null)
      else show(d, hash)
    },

    reload() {
      void reloadFromDisk(view.state.doc)
    },

    keepMine(hash) {
      entry.keepMine = true
      deps.setDiskHash(hash)
      setOutside(null)
    },

    dismissNotice() {
      setNotice(null)
    },

    docChanged() {
      deps.setDirty(isTabDirty(!view.state.doc.eq(saved), entry.diskHash))
    },

    dispose() {
      alive = false
    }
  }
}
