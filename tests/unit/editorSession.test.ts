import { history, undo } from '@codemirror/commands'
import { EditorSelection, EditorState, Transaction, type TransactionSpec } from '@codemirror/state'
import { describe, expect, it, vi } from 'vitest'
import type { FileRead, FileWrite } from '../../src/shared/files'
import { createEditorSession, type SessionUi } from '../../src/renderer/src/editor/session'

// La sesión de un editor con un estado de CodeMirror sin DOM y un disco falso
// cuyas lecturas y escrituras se resuelven a mano: así se prueban los órdenes
// que en la app dependen de tiempos (escribir mientras se lee, un aviso que
// llega mientras se guarda).

interface Pending<T> {
  resolve: (v: T) => void
  reject: (e: unknown) => void
}

function pending<T>(): { promise: Promise<T> } & Pending<T> {
  let resolve!: (v: T) => void
  let reject!: (e: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

// Deja correr lo que espera a una promesa ya resuelta.
const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 0))

function setup(text = 'uno\ndos\ntres', hash = 'A') {
  let state = EditorState.create({ doc: text, extensions: [EditorState.lineSeparator.of('\n'), history()] })
  const reads: Array<Pending<FileRead>> = []
  const writes: Array<Pending<FileWrite> & { text: string; expected: string | null }> = []
  const files = {
    read: vi.fn((_root: string, _rel: string) => {
      const p = pending<FileRead>()
      reads.push(p)
      return p.promise
    }),
    write: vi.fn((_root: string, _rel: string, out: string, expected: string | null) => {
      const p = pending<FileWrite>()
      writes.push({ ...p, text: out, expected })
      return p.promise
    })
  }
  const entry = { format: { eol: 'lf' as const, finalNewline: false, bom: false }, diskHash: hash as string | null, keepMine: false }
  let ui: SessionUi = { notice: null, outside: null }
  let dirty = false
  const view = {
    get state() {
      return state
    },
    dispatch(spec: TransactionSpec | Transaction) {
      const tr = spec instanceof Transaction ? spec : state.update(spec)
      state = tr.state
      if (tr.docChanged) session.docChanged()
    }
  }
  const session = createEditorSession({
    root: '/p',
    rel: 'a.txt',
    view,
    saved: state.doc,
    entry,
    files,
    setDiskHash: (h) => {
      entry.diskHash = h
    },
    setDirty: (d) => {
      dirty = d
    },
    render: (u) => {
      ui = u
    }
  })
  return {
    session,
    files,
    reads,
    writes,
    entry,
    text: () => state.doc.toString(),
    selection: () => state.selection,
    select: (anchor: number, head = anchor) => view.dispatch({ selection: EditorSelection.single(anchor, head) }),
    type: (insert: string, at = 0) => view.dispatch({ changes: { from: at, insert }, userEvent: 'input.type' }),
    undo: () => undo(view),
    ui: () => ui,
    dirty: () => dirty
  }
}

describe('sesión del editor: cambios de fuera', () => {
  it('con la pestaña limpia, un cambio de fuera se recarga solo', async () => {
    const t = setup()
    t.session.fileChanged('B')
    expect(t.files.read).toHaveBeenCalledTimes(1)
    t.reads[0]!.resolve({ status: 'ok', text: 'uno\nDOS\ntres', hash: 'B' })
    await settle()
    expect(t.text()).toBe('uno\nDOS\ntres')
    expect(t.entry.diskHash).toBe('B')
    expect(t.dirty()).toBe(false)
    expect(t.ui().outside).toBeNull()
  })

  it('al recargarse sola, el cursor sigue al mismo texto si se insertaron líneas arriba', async () => {
    const t = setup()
    // "tr|es"
    t.select(8 + 2)
    t.session.fileChanged('B')
    t.reads[0]!.resolve({ status: 'ok', text: 'import x\n\nuno\ndos\ntres', hash: 'B' })
    await settle()
    expect(t.selection().main.head).toBe(18 + 2)
  })

  it('con cambios sin guardar, un cambio de fuera muestra el aviso y no toca el texto', () => {
    const t = setup()
    t.type('mio ')
    expect(t.dirty()).toBe(true)
    t.session.fileChanged('B')
    expect(t.files.read).not.toHaveBeenCalled()
    expect(t.ui().outside).toEqual({ kind: 'changed', hash: 'B' })
    expect(t.text()).toBe('mio uno\ndos\ntres')
  })

  it('un archivo borrado muestra su aviso y la pestaña cuenta como sin guardar', () => {
    const t = setup()
    t.session.fileChanged(null)
    expect(t.ui().outside).toEqual({ kind: 'deleted' })
    expect(t.entry.diskHash).toBeNull()
    expect(t.dirty()).toBe(true)
  })

  it('si el usuario escribe mientras dura la lectura de una recarga, la segunda decisión muestra el aviso y no pisa', async () => {
    const t = setup()
    // La pestaña está limpia: el cambio de fuera se va a recargar y empieza a leer.
    t.session.fileChanged('B')
    expect(t.files.read).toHaveBeenCalledTimes(1)
    // Mientras se lee, el usuario escribe.
    t.type('mio ')
    t.reads[0]!.resolve({ status: 'ok', text: 'de fuera', hash: 'B' })
    await settle()
    expect(t.text()).toBe('mio uno\ndos\ntres')
    expect(t.ui().outside).toEqual({ kind: 'changed', hash: 'B' })
    expect(t.dirty()).toBe(true)
    // El editor sigue sabiendo lo que leyó: ⌘S sin resolver el aviso no pisa.
    expect(t.entry.diskHash).toBe('A')
  })

  it('«Mantener el mío» con la pestaña ya limpia: ⌘S igual escribe la versión del editor', async () => {
    const t = setup()
    t.type('mio ')
    t.session.fileChanged('B')
    expect(t.ui().outside).toEqual({ kind: 'changed', hash: 'B' })
    // Deshacer deja el texto como se leyó: la pestaña queda limpia, el aviso sigue.
    t.undo()
    expect(t.text()).toBe('uno\ndos\ntres')
    expect(t.dirty()).toBe(false)
    t.session.keepMine('B')
    expect(t.ui().outside).toBeNull()
    const saving = t.session.save()
    expect(t.writes[0]).toMatchObject({ text: 'uno\ndos\ntres', expected: 'B' })
    t.writes[0]!.resolve({ status: 'saved', hash: 'A' })
    expect(await saving).toBe(true)
    expect(t.entry).toMatchObject({ diskHash: 'A', keepMine: false })
  })

  it('Recargar descarta lo del editor y trae lo del disco', async () => {
    const t = setup()
    t.type('mio ')
    t.session.fileChanged('B')
    t.session.reload()
    t.reads[0]!.resolve({ status: 'ok', text: 'de fuera', hash: 'B' })
    await settle()
    expect(t.text()).toBe('de fuera')
    expect(t.dirty()).toBe(false)
    expect(t.ui().outside).toBeNull()
  })
})

describe('sesión del editor: Recargar', () => {
  it('lo que se escribió mientras se leía no se descarta: vuelve el aviso', async () => {
    const t = setup()
    t.type('mio ')
    t.session.fileChanged('B')
    // Clic en Recargar: empieza a leer...
    t.session.reload()
    // ...y el usuario sigue escribiendo antes de que termine.
    t.type('más ')
    t.reads[0]!.resolve({ status: 'ok', text: 'de fuera', hash: 'B' })
    await settle()
    expect(t.text()).toBe('más mio uno\ndos\ntres')
    expect(t.ui().outside).toEqual({ kind: 'changed', hash: 'B' })
    expect(t.dirty()).toBe(true)
    expect(t.entry.diskHash).toBe('A')
  })

  it('sin escribir durante la lectura, descarta y trae lo más nuevo del disco aunque cambie otra vez', async () => {
    const t = setup()
    t.type('mio ')
    t.session.fileChanged('B')
    t.session.reload()
    // Otro cambio de fuera mientras se lee: se vuelve a leer y manda lo más nuevo.
    t.session.fileChanged('C')
    expect(t.files.read).toHaveBeenCalledTimes(2)
    t.reads[0]!.resolve({ status: 'ok', text: 'de fuera B', hash: 'B' })
    t.reads[1]!.resolve({ status: 'ok', text: 'de fuera C', hash: 'C' })
    await settle()
    expect(t.text()).toBe('de fuera C')
    expect(t.entry.diskHash).toBe('C')
    expect(t.dirty()).toBe(false)
    expect(t.ui().outside).toBeNull()
  })
})

describe('sesión del editor: guardar', () => {
  it('escribe solo si el disco sigue con lo que conoce el editor', async () => {
    const t = setup()
    t.type('x')
    const saving = t.session.save()
    expect(t.writes[0]).toMatchObject({ text: 'xuno\ndos\ntres', expected: 'A' })
    t.writes[0]!.resolve({ status: 'saved', hash: 'X' })
    expect(await saving).toBe(true)
    expect(t.entry.diskHash).toBe('X')
    expect(t.dirty()).toBe(false)
  })

  it('sin cambios no escribe nada', async () => {
    const t = setup()
    expect(await t.session.save()).toBe(true)
    expect(t.files.write).not.toHaveBeenCalled()
  })

  it('si el disco cambió, no pisa: muestra el aviso', async () => {
    const t = setup()
    t.type('x')
    const saving = t.session.save()
    t.writes[0]!.resolve({ status: 'conflict', diskHash: 'B' })
    expect(await saving).toBe(false)
    expect(t.ui().outside).toEqual({ kind: 'changed', hash: 'B' })
    expect(t.dirty()).toBe(true)
  })

  it('el aviso tardío de la vigilancia sobre el mismo cambio no lee ni quita el aviso del conflicto', async () => {
    const t = setup()
    t.type('mio ')
    const saving = t.session.save()
    t.writes[0]!.resolve({ status: 'conflict', diskHash: 'B' })
    await saving
    t.session.fileChanged('B')
    expect(t.files.read).not.toHaveBeenCalled()
    expect(t.ui().outside).toEqual({ kind: 'changed', hash: 'B' })
    expect(t.text()).toBe('mio uno\ndos\ntres')
  })

  it('un fallo al escribir deja el aviso en español y la pestaña sin guardar', async () => {
    const t = setup()
    t.type('x')
    const saving = t.session.save()
    t.writes[0]!.resolve({ status: 'error' })
    expect(await saving).toBe(false)
    expect(t.ui().notice).toBe('No se pudo guardar el archivo.')
    expect(t.dirty()).toBe(true)
  })

  it('sin acceso a la carpeta (o si ya no existe), el aviso nombra las dos cosas', async () => {
    const t = setup()
    t.type('x')
    const saving = t.session.save()
    t.writes[0]!.resolve({ status: 'not-allowed' })
    expect(await saving).toBe(false)
    expect(t.ui().notice).toBe('No se guardó: la carpeta de este archivo ya no existe o TermIA ya no tiene acceso a ella.')
    expect(t.dirty()).toBe(true)
  })

  it('un guardado exitoso borra el aviso que había al empezar', async () => {
    const t = setup()
    t.type('x')
    const first = t.session.save()
    t.writes[0]!.resolve({ status: 'error' })
    await first
    expect(t.ui().notice).toBe('No se pudo guardar el archivo.')
    const second = t.session.save()
    t.writes[1]!.resolve({ status: 'saved', hash: 'X' })
    expect(await second).toBe(true)
    expect(t.ui().notice).toBeNull()
  })

  it('un aviso que llegó mientras se guardaba sigue a la vista después de guardar', async () => {
    const t = setup()
    // Un cambio de fuera con la pestaña limpia empieza una recarga...
    t.session.fileChanged('B')
    // ...el usuario escribe y guarda antes de que termine de leerse...
    t.type('x')
    const saving = t.session.save()
    // ...la recarga falla mientras se guarda, y después el guardado termina bien.
    t.reads[0]!.reject(new Error('sin respuesta'))
    await settle()
    expect(t.ui().notice).toBe('No se pudo recargar el archivo.')
    t.writes[0]!.resolve({ status: 'saved', hash: 'X' })
    expect(await saving).toBe(true)
    expect(t.ui().notice).toBe('No se pudo recargar el archivo.')
  })

  it('el aviso de un cambio de fuera que llegó mientras se guardaba sigue; el del propio guardado se quita', async () => {
    const t = setup()
    t.type('x')
    const saving = t.session.save()
    // Otro programa escribió después de este guardado: su aviso debe quedar.
    t.session.fileChanged('C')
    expect(t.ui().outside).toEqual({ kind: 'changed', hash: 'C' })
    t.writes[0]!.resolve({ status: 'saved', hash: 'X' })
    expect(await saving).toBe(true)
    expect(t.ui().outside).toEqual({ kind: 'changed', hash: 'C' })

    // La vigilancia avisa del propio guardado antes de que llegue su respuesta.
    const u = setup()
    u.type('x')
    const own = u.session.save()
    u.session.fileChanged('X')
    expect(u.ui().outside).toEqual({ kind: 'changed', hash: 'X' })
    u.writes[0]!.resolve({ status: 'saved', hash: 'X' })
    expect(await own).toBe(true)
    expect(u.ui().outside).toBeNull()
  })

  it('si el aviso de borrado llega mientras se guarda, el guardado no lo contradice: sigue sin guardar y ⌘S lo vuelve a crear', async () => {
    const t = setup()
    t.type('x')
    const saving = t.session.save()
    // El archivo se borra mientras se guarda y la vigilancia avisa antes de la respuesta.
    t.session.fileChanged(null)
    expect(t.ui().outside).toEqual({ kind: 'deleted' })
    t.writes[0]!.resolve({ status: 'saved', hash: 'X' })
    expect(await saving).toBe(true)
    // El aviso dice que ya no existe: el editor no lo da por guardado.
    expect(t.ui().outside).toEqual({ kind: 'deleted' })
    expect(t.entry.diskHash).toBeNull()
    expect(t.dirty()).toBe(true)
    // ⌘S escribe, esperando que el archivo no exista, aunque el texto sea el guardado.
    const again = t.session.save()
    expect(t.files.write).toHaveBeenCalledTimes(2)
    expect(t.writes[1]).toMatchObject({ text: 'xuno\ndos\ntres', expected: null })
    t.writes[1]!.resolve({ status: 'saved', hash: 'X' })
    expect(await again).toBe(true)
    expect(t.ui().outside).toBeNull()
    expect(t.entry.diskHash).toBe('X')
    expect(t.dirty()).toBe(false)
  })

  it('el aviso del archivo borrado que había al empezar se quita cuando ⌘S lo vuelve a crear', async () => {
    const t = setup()
    t.session.fileChanged(null)
    expect(t.ui().outside).toEqual({ kind: 'deleted' })
    const saving = t.session.save()
    expect(t.writes[0]).toMatchObject({ expected: null })
    t.writes[0]!.resolve({ status: 'saved', hash: 'A' })
    expect(await saving).toBe(true)
    expect(t.ui().outside).toBeNull()
    expect(t.dirty()).toBe(false)
  })
})
