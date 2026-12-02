import { unlinkSync } from 'node:fs'
import { sanitizeSavedLayout, type ClaudeResume, type LayoutReport, type RestorePlan, type SavedLayout } from '../../shared/layout'
import type { ConsoleId } from '../../shared/types'
import { readJson, writeJsonAtomicSync } from '../store/jsonFile'
import { pathsToCheck, photoOf, planRestore } from './layoutPlan'

export interface LayoutStoreDeps {
  file: string // <userData>/consolas.json
  home: string
  options: () => { reopen: boolean; resume: boolean }
  shellPids: () => ReadonlyMap<ConsoleId, number>
  lookup: (shells: ReadonlyMap<ConsoleId, number>) => Promise<Map<ConsoleId, ClaudeResume>>
  lookupSync: (shells: ReadonlyMap<ConsoleId, number>) => Map<ConsoleId, ClaudeResume>
  isDir: (p: string) => Promise<boolean>
  isFile: (p: string) => Promise<boolean>
  setTimer: (fn: () => void, ms: number) => () => void
}

// Se juntan los informes seguidos en una sola escritura.
const WRITE_DELAY_MS = 500
// Claude escribe su archivo de sesión un momento después de arrancar: mientras
// alguna consola corre un comando, se vuelve a buscar.
const POLL_MS = 15_000

const isObject = (x: unknown): x is object => typeof x === 'object' && x !== null

// La foto de las pestañas en consolas.json (ver shared/layout.ts). La interfaz
// informa la disposición; este objeto busca las sesiones de Claude, escribe el
// archivo y, al cerrar, lo deja fijo antes de que se corten las shells.
//
// Todas las escrituras son síncronas (el archivo es chico): así una búsqueda que
// termina tarde no puede pisar la foto que se fijó al cerrar.
export class LayoutStore {
  private photo: SavedLayout | null = null
  private lastReport: LayoutReport | null = null
  private lastWritten: string | null = null
  private frozen = false
  private seq = 0
  private cancelWrite: (() => void) | null = null
  private cancelPoll: (() => void) | null = null

  constructor(private readonly d: LayoutStoreDeps) {}

  async load(): Promise<void> {
    const raw = await readJson<unknown>(this.d.file, isObject, null)
    this.photo = sanitizeSavedLayout(raw)
    this.lastWritten = this.photo ? this.serialize(this.photo) : null
  }

  // El plan para restaurar al abrir, con las carpetas y archivos que existen.
  async plan(): Promise<RestorePlan | null> {
    const { reopen, resume } = this.d.options()
    const photo = this.photo
    if (!reopen || !photo) return null
    const { dirs, files } = pathsToCheck(photo, resume)
    const okDirs = await Promise.all(dirs.map((p) => this.d.isDir(p).catch(() => false)))
    const okFiles = await Promise.all(files.map((p) => this.d.isFile(p).catch(() => false)))
    return planRestore(photo, { resume, home: this.d.home }, {
      dirs: new Set(dirs.filter((_, i) => okDirs[i])),
      files: new Set(files.filter((_, i) => okFiles[i]))
    })
  }

  report(r: LayoutReport): void {
    if (this.frozen) return
    this.lastReport = r
    this.cancelWrite?.()
    this.cancelWrite = this.d.setTimer(() => {
      this.cancelWrite = null
      void this.flush()
    }, WRITE_DELAY_MS)
  }

  // Un ajuste cambió: apagar «Reabrir» borra lo guardado; con él encendido, se
  // guarda de inmediato (con o sin sesiones, según «Retomar»).
  settingsChanged(): void {
    if (this.frozen) return
    if (!this.d.options().reopen) {
      this.cancelTimers()
      this.seq++
      this.remove()
      return
    }
    this.cancelWrite?.()
    this.cancelWrite = null
    void this.flush()
  }

  // Para la caída de la interfaz: la foto con las sesiones de este momento, antes
  // de que se cierren sus consolas. Después sigue aceptando informes.
  snapshotNow(): void {
    if (this.frozen) return
    this.cancelTimers()
    this.seq++
    const { reopen, resume } = this.d.options()
    // Sin informe de esta interfaz, la foto cargada queda tal cual.
    if (!reopen || !this.lastReport) return
    const sessions = resume ? this.d.lookupSync(this.d.shellPids()) : new Map<ConsoleId, ClaudeResume>()
    this.write(photoOf(this.lastReport, sessions, resume))
    // La interfaz que lo mandó ya no existe (o TermIA se cierra): ese informe no
    // vuelve a usarse. Si no, salir mientras la recargada restaura lo
    // fotografiaría con las shells nuevas y perdería las sesiones.
    this.lastReport = null
  }

  // Al cerrar la ventana: la foto final (vacía si se cerró por quedar sin
  // pestañas). Desde aquí se ignora todo.
  freeze(empty: boolean): void {
    if (this.frozen) return
    if (empty) {
      this.cancelTimers()
      this.seq++
      if (this.d.options().reopen) this.write({ tabs: [], colors: {} })
    } else {
      this.snapshotNow()
    }
    this.frozen = true
  }

  dispose(): void {
    this.cancelTimers()
    this.seq++
  }

  private async flush(): Promise<void> {
    const { reopen, resume } = this.d.options()
    const r = this.lastReport
    if (this.frozen || !reopen || !r) return
    const seq = ++this.seq
    let sessions = new Map<ConsoleId, ClaudeResume>()
    if (resume) sessions = await this.d.lookup(this.d.shellPids()).catch(() => new Map<ConsoleId, ClaudeResume>())
    // Mientras se buscaba, llegó otro informe, se cerró o cambió un ajuste.
    if (seq !== this.seq || this.frozen) return
    this.write(photoOf(r, sessions, resume))
    this.cancelPoll?.()
    this.cancelPoll = null
    if (resume && r.tabs.some((t) => t.kind === 'console' && t.running)) {
      this.cancelPoll = this.d.setTimer(() => {
        this.cancelPoll = null
        void this.flush()
      }, POLL_MS)
    }
  }

  private write(photo: SavedLayout): void {
    this.photo = photo
    const text = this.serialize(photo)
    if (text === this.lastWritten) return
    try {
      writeJsonAtomicSync(this.d.file, { version: 1, ...photo })
      this.lastWritten = text
    } catch (err) {
      console.error('[consolas] no se pudo guardar:', err)
    }
  }

  private remove(): void {
    this.photo = null
    this.lastWritten = null
    try {
      unlinkSync(this.d.file)
    } catch {
      // No había nada guardado.
    }
  }

  private cancelTimers(): void {
    this.cancelWrite?.()
    this.cancelPoll?.()
    this.cancelWrite = null
    this.cancelPoll = null
  }

  private serialize(photo: SavedLayout): string {
    return JSON.stringify(photo)
  }
}
