import { open, readdir, stat } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, resolve } from 'node:path'

// Los proyectos de GitLab que Claude Code tocó en una conversación. Se lee el
// archivo de la conversación (~/.claude/projects/<carpeta>/<sesión>.jsonl, una
// línea JSON por evento) solo para sacar referencias: de qué se habló, las
// órdenes y sus salidas nunca se guardan ni salen de aquí. El formato no está
// documentado: se leyó de Claude Code 2.1.333 y 2.1.334. Si cambia, aquí no se
// encuentra nada y no se rompe nada.

export interface TranscriptRefs {
  // ruta de proyecto (`g/p`) o número en texto → hora más reciente (ms)
  projects: Map<string, number>
  // ruta local absoluta → hora más reciente (ms)
  paths: Map<string, number>
}

const PROJECT_KEYS = ['project_id', 'id', 'project', 'full_path', 'fullPath', 'projectPath']
const FILE_TOOLS = new Set(['Read', 'Edit', 'Write', 'NotebookEdit'])
const PROJECT_PATH = /^[A-Za-z0-9._-]+(?:\/[A-Za-z0-9._-]+)+$/
const ARG = String.raw`('[^']*'|"[^"]*"|[^\s;&|()<>]+)`
const CD = new RegExp(String.raw`(?:^|[\s;&|(])cd\s+${ARG}`, 'g')
const GIT_C = new RegExp(String.raw`(?:^|[\s;&|(])git\s+(?:[^;&|]*?\s)?-C\s+${ARG}`, 'g')

const isRecord = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x)

function projectPathOf(x: unknown): string | null {
  if (typeof x !== 'string' || x.length > 255 || !PROJECT_PATH.test(x)) return null
  return x.split('/').some((p) => p === '.' || p === '..') ? null : x
}

function projectNumberOf(x: unknown): string | null {
  if (typeof x === 'number' && Number.isSafeInteger(x) && x > 0) return String(x)
  if (typeof x === 'string' && /^[1-9]\d{0,11}$/.test(x)) return x
  return null
}

function keep(map: Map<string, number>, key: string, when: number): void {
  const prev = map.get(key)
  if (prev === undefined || when > prev) map.set(key, when)
}

function shellArg(raw: string, base: string, home: string): string | null {
  let a = raw
  if ((a.startsWith("'") && a.endsWith("'")) || (a.startsWith('"') && a.endsWith('"'))) a = a.slice(1, -1)
  if (a === '' || a === '-' || /[$`*?[\]{}]/.test(a)) return null
  if (a === '~') a = home
  else if (a.startsWith('~/')) a = home + a.slice(1)
  else if (a.startsWith('~')) return null
  return isAbsolute(a) ? resolve(a) : resolve(base, a)
}

export function extractRefs(lines: readonly string[], opts: { since: number; sessionCwd: string; home: string }): TranscriptRefs {
  const out: TranscriptRefs = { projects: new Map(), paths: new Map() }
  for (const line of lines) {
    if (!line.startsWith('{')) continue
    let o: unknown
    try {
      o = JSON.parse(line)
    } catch {
      continue
    }
    if (!isRecord(o) || typeof o.timestamp !== 'string') continue
    const when = Date.parse(o.timestamp)
    if (!Number.isFinite(when) || when < opts.since) continue
    const content = isRecord(o.message) ? o.message.content : null
    if (!Array.isArray(content)) continue
    const base = typeof o.cwd === 'string' && isAbsolute(o.cwd) ? o.cwd : opts.sessionCwd
    for (const block of content) {
      if (!isRecord(block) || block.type !== 'tool_use' || typeof block.name !== 'string' || !isRecord(block.input)) continue
      const { name, input } = block
      if (/gitlab/i.test(name)) {
        const n = projectNumberOf(input.project_id)
        if (n) keep(out.projects, n, when)
        for (const k of PROJECT_KEYS) {
          const p = projectPathOf(input[k])
          if (p) keep(out.projects, p, when)
        }
      } else if (FILE_TOOLS.has(name)) {
        const f = input.file_path ?? input.notebook_path
        if (typeof f === 'string' && isAbsolute(f) && f.length <= 4096) keep(out.paths, resolve(f), when)
      } else if (name === 'Bash' && typeof input.command === 'string' && input.command.length <= 20_000) {
        for (const re of [CD, GIT_C]) {
          re.lastIndex = 0
          for (const m of input.command.matchAll(re)) {
            const p = shellArg(m[1]!, base, opts.home)
            if (p) keep(out.paths, p, when)
          }
        }
      }
    }
  }
  return out
}

export const FIRST_READ_BYTES = 16 * 1024 * 1024

interface TailDeps {
  readSlice?: (file: string, start: number, length: number) => Promise<Buffer>
  size?: (file: string) => Promise<number>
  firstReadBytes?: number
}

async function defaultReadSlice(file: string, start: number, length: number): Promise<Buffer> {
  const fh = await open(file, 'r')
  try {
    const buf = Buffer.alloc(length)
    const { bytesRead } = await fh.read(buf, 0, length, start)
    return buf.subarray(0, bytesRead)
  } finally {
    await fh.close()
  }
}

async function defaultSize(file: string): Promise<number> {
  return (await stat(file)).size
}

// Lee una conversación de a pedazos: la primera vez, solo el final; después,
// solo lo que se agregó. Una última línea sin terminar se vuelve a leer la
// próxima vez.
export class TranscriptTail {
  private readonly offsets = new Map<string, number>()
  private readonly readSlice: (file: string, start: number, length: number) => Promise<Buffer>
  private readonly size: (file: string) => Promise<number>
  private readonly firstRead: number

  constructor(d: TailDeps = {}) {
    this.readSlice = d.readSlice ?? defaultReadSlice
    this.size = d.size ?? defaultSize
    this.firstRead = d.firstReadBytes ?? FIRST_READ_BYTES
  }

  async read(file: string): Promise<string[]> {
    let size: number
    try {
      size = await this.size(file)
    } catch {
      return []
    }
    let start = this.offsets.get(file)
    let fresh = false
    // La primera vez, si el archivo encogió, o si se agregó más que el tope
    // desde la última lectura (horas con la ventana oculta): solo el final.
    if (start === undefined || size < start || size - start > this.firstRead) {
      start = Math.max(0, size - this.firstRead)
      fresh = true
    }
    if (size === start) {
      this.offsets.set(file, start)
      return []
    }
    // Empezando a mitad del archivo, se lee un byte antes: si es un salto de
    // línea, la primera línea está entera; si no, está cortada y se descarta.
    const from = fresh && start > 0 ? start - 1 : start
    let chunk: Buffer
    try {
      chunk = await this.readSlice(file, from, size - from)
    } catch {
      return []
    }
    if (from < start) {
      const firstNl = chunk.indexOf(0x0a)
      if (firstNl < 0) {
        this.offsets.set(file, start)
        return []
      }
      chunk = chunk.subarray(firstNl + 1)
      start = from + firstNl + 1
    }
    // Se corta en el último salto de línea, contando bytes: un carácter UTF-8
    // partido en un borde nunca corre el desplazamiento.
    const lastNl = chunk.lastIndexOf(0x0a)
    if (lastNl < 0) {
      this.offsets.set(file, start)
      return []
    }
    this.offsets.set(file, start + lastNl + 1)
    const lines = chunk.subarray(0, lastNl).toString('utf8').split('\n')
    return lines.filter((l) => l.length > 0)
  }

  forget(file: string): void {
    this.offsets.delete(file)
  }
}

const MAX_SUBAGENTS = 50
const SUBAGENT_FILE = /^agent-[A-Za-z0-9_-]+\.jsonl$/

// Las conversaciones de los subagentes de una sesión. Claude Code (2.1.335) las
// guarda aparte, en <carpeta>/<sesión>/subagents/agent-<id>.jsonl, con el mismo
// formato. Solo las que cambiaron desde `since`: las 50 más recientes.
export async function subagentTranscripts(sessionFile: string, since: number): Promise<string[]> {
  if (!sessionFile.endsWith('.jsonl')) return []
  const dir = join(dirname(sessionFile), basename(sessionFile, '.jsonl'), 'subagents')
  let names: string[]
  try {
    names = await readdir(dir)
  } catch {
    return []
  }
  const found: Array<{ file: string; mtime: number }> = []
  for (const name of names) {
    if (!SUBAGENT_FILE.test(name)) continue
    const file = join(dir, name)
    try {
      const st = await stat(file)
      if (st.isFile() && st.mtimeMs >= since) found.push({ file, mtime: st.mtimeMs })
    } catch {
      // se borró entre la lista y el stat
    }
  }
  return found
    .sort((a, b) => b.mtime - a.mtime)
    .slice(0, MAX_SUBAGENTS)
    .map((f) => f.file)
}
