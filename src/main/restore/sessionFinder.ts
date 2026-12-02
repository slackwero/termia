import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { readdir, readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { isAbsolutePathText, type ClaudeResume } from '../../shared/layout'
import { isSessionId } from '../../shared/sessions'
import type { ConsoleId } from '../../shared/types'
import { encodeProjectDir } from '../claude/sessions'

// Qué sesión de Claude Code corre en cada consola. Claude Code escribe un
// archivo por proceso en ~/.claude/sessions/<pid>.json, con su sessionId, su
// carpeta (cwd) y su tipo (kind). No está documentado: se leyó de Claude Code
// 2.1.333 y 2.1.334. Si cambia, solo hay que tocar este archivo.
//
// Un archivo es de una consola si su proceso desciende de la shell de esa
// consola. El `id` del protocolo de estado (OSC 7501) no sirve para esto: no es
// la sesión.

export interface ProcEntry {
  pid: number
  ppid: number
}

export interface SessionFile {
  pid: number
  sessionId: string
  cwd: string
}

const SESSION_FILE_NAME = /^(\d{1,10})\.json$/
const MAX_FILE_BYTES = 64 * 1024
const MAX_FILES = 200
const MAX_HOPS = 64

// La salida de `ps -A -o pid=,ppid=`.
export function parsePsTable(stdout: string): ProcEntry[] {
  const out: ProcEntry[] = []
  for (const line of stdout.split('\n')) {
    const m = /^\s*(\d+)\s+(\d+)\s*$/.exec(line)
    if (m) out.push({ pid: Number(m[1]), ppid: Number(m[2]) })
  }
  return out
}

// `name` es el nombre del archivo: «<pid>.json». Solo cuenta una sesión
// interactiva, con un UUID y una carpeta absoluta, cuyo pid coincide con el nombre.
export function parseSessionFile(name: string, text: string): SessionFile | null {
  const m = SESSION_FILE_NAME.exec(name)
  if (!m || text.length > MAX_FILE_BYTES) return null
  let o: unknown
  try {
    o = JSON.parse(text)
  } catch {
    return null
  }
  if (typeof o !== 'object' || o === null) return null
  const r = o as Record<string, unknown>
  if (r.pid !== Number(m[1]) || r.kind !== 'interactive') return null
  if (typeof r.sessionId !== 'string' || !isSessionId(r.sessionId) || !isAbsolutePathText(r.cwd)) return null
  return { pid: r.pid, sessionId: r.sessionId, cwd: r.cwd }
}

// Cuántos saltos hay desde `pid` hasta la shell de una consola, subiendo por los
// padres. Cero si es la shell misma (`exec claude`).
function shellOf(pid: number, parents: ReadonlyMap<number, number>, shellToConsole: ReadonlyMap<number, ConsoleId>): { id: ConsoleId; hops: number } | null {
  const seen = new Set<number>()
  let current = pid
  for (let hops = 0; hops <= MAX_HOPS; hops++) {
    const id = shellToConsole.get(current)
    if (id !== undefined) return { id, hops }
    if (seen.has(current)) return null
    seen.add(current)
    const parent = parents.get(current)
    if (parent === undefined) return null
    current = parent
  }
  return null
}

// Por cada consola, el Claude más cercano a su shell que tenga transcripción.
export function findConsoleSessions(
  shells: ReadonlyMap<ConsoleId, number>,
  procs: readonly ProcEntry[],
  files: readonly SessionFile[],
  hasTranscript: (f: SessionFile) => boolean
): Map<ConsoleId, ClaudeResume> {
  const parents = new Map(procs.map((p) => [p.pid, p.ppid]))
  const shellToConsole = new Map<number, ConsoleId>()
  for (const [id, pid] of shells) shellToConsole.set(pid, id)
  const best = new Map<ConsoleId, { hops: number; file: SessionFile }>()
  for (const file of files) {
    const owner = shellOf(file.pid, parents, shellToConsole)
    if (!owner) continue
    const current = best.get(owner.id)
    if (current && current.hops <= owner.hops) continue
    if (!hasTranscript(file)) continue
    best.set(owner.id, { hops: owner.hops, file })
  }
  const out = new Map<ConsoleId, ClaudeResume>()
  for (const [id, { file }] of best) out.set(id, { sessionId: file.sessionId, cwd: file.cwd })
  return out
}

export interface SessionFinderDeps {
  sessionsDir: string // ~/.claude/sessions
  projectsDir: string // ~/.claude/projects
  // La salida de `/bin/ps -A -o pid=,ppid=`, o null si falló.
  ps: () => Promise<string | null>
  psSync: () => string | null
}

function transcriptPath(projectsDir: string, f: SessionFile): string {
  return join(projectsDir, encodeProjectDir(f.cwd), `${f.sessionId}.jsonl`)
}

export async function lookupSessions(shells: ReadonlyMap<ConsoleId, number>, d: SessionFinderDeps): Promise<Map<ConsoleId, ClaudeResume>> {
  if (shells.size === 0) return new Map()
  const table = await d.ps().catch(() => null)
  if (table === null) return new Map()
  let names: string[]
  try {
    names = (await readdir(d.sessionsDir)).filter((n) => SESSION_FILE_NAME.test(n)).slice(0, MAX_FILES)
  } catch {
    return new Map()
  }
  const files: SessionFile[] = []
  for (const name of names) {
    try {
      const path = join(d.sessionsDir, name)
      if ((await stat(path)).size > MAX_FILE_BYTES) continue
      const f = parseSessionFile(name, await readFile(path, 'utf8'))
      if (f) files.push(f)
    } catch {
      // Un archivo que desaparece mientras se lee es un Claude que terminó.
    }
  }
  const withTranscript = new Set<SessionFile>()
  for (const f of files) {
    try {
      if ((await stat(transcriptPath(d.projectsDir, f))).isFile()) withTranscript.add(f)
    } catch {
      // Sin transcripción: Claude se abrió y no se le escribió nada.
    }
  }
  return findConsoleSessions(shells, parsePsTable(table), files, (f) => withTranscript.has(f))
}

// La misma búsqueda, síncrona: al cerrar la ventana no hay tiempo para esperar.
export function lookupSessionsSync(shells: ReadonlyMap<ConsoleId, number>, d: SessionFinderDeps): Map<ConsoleId, ClaudeResume> {
  if (shells.size === 0) return new Map()
  let table: string | null
  try {
    table = d.psSync()
  } catch {
    table = null
  }
  if (table === null) return new Map()
  let names: string[]
  try {
    names = readdirSync(d.sessionsDir).filter((n) => SESSION_FILE_NAME.test(n)).slice(0, MAX_FILES)
  } catch {
    return new Map()
  }
  const files: SessionFile[] = []
  for (const name of names) {
    try {
      const path = join(d.sessionsDir, name)
      if (statSync(path).size > MAX_FILE_BYTES) continue
      const f = parseSessionFile(name, readFileSync(path, 'utf8'))
      if (f) files.push(f)
    } catch {
      // Un archivo que desaparece mientras se lee es un Claude que terminó.
    }
  }
  return findConsoleSessions(shells, parsePsTable(table), files, (f) => existsSync(transcriptPath(d.projectsDir, f)))
}
