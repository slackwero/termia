import { open, readdir as fsReaddir, stat as fsStat } from 'node:fs/promises'
import { join } from 'node:path'
import { cleanText } from '../../shared/sanitize'
import type { ClaudeSession } from '../../shared/sessions'

const TAIL_BYTES = 256 * 1024
const HEAD_BYTES = 64 * 1024
const MAX_PER_PROJECT = 50
const MAX_TOTAL = 100
const NO_TITLE = 'Sesión sin título'
const SESSION_FILE = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.jsonl$/i

// Claude Code nombra la carpeta de un proyecto con su ruta, cambiando todo
// carácter que no sea letra o número por «-».
export function encodeProjectDir(path: string): string {
  return path.replace(/[^A-Za-z0-9]/g, '-')
}

export interface SessionSummary {
  title: string | null
  lastPrompt: string | null
  cwd: string | null
  branch: string | null
}

function str(x: unknown): string | null {
  return typeof x === 'string' && x !== '' ? x : null
}

// Toma de las líneas de un .jsonl lo último que dicen el título, el último
// pedido, la carpeta y la rama. Lo que no es JSON (p. ej. la última línea, que
// puede estar cortada a la mitad mientras se escribe) se ignora.
export function summarizeSessionLines(lines: string[]): SessionSummary {
  const out: SessionSummary = {
    title: null,
    lastPrompt: null,
    cwd: null,
    branch: null
  }
  for (const line of lines) {
    if (!line.startsWith('{')) continue
    let o: unknown
    try {
      o = JSON.parse(line)
    } catch {
      continue
    }
    if (typeof o !== 'object' || o === null) continue
    const r = o as Record<string, unknown>
    if (r.type === 'ai-title') out.title = str(r.aiTitle) ?? out.title
    else if (r.type === 'last-prompt') out.lastPrompt = str(r.lastPrompt) ?? out.lastPrompt
    out.cwd = str(r.cwd) ?? out.cwd
    out.branch = str(r.gitBranch) ?? out.branch
  }
  return out
}

export interface SessionsDeps {
  projectsDir: string
  readSlice?: (file: string, start: number, length: number) => Promise<string>
  stat?: (path: string) => Promise<{ mtimeMs: number; size: number; isFile: () => boolean }>
  readdir?: (path: string) => Promise<string[]>
}

async function defaultReadSlice(file: string, start: number, length: number): Promise<string> {
  const fh = await open(file, 'r')
  try {
    const buf = Buffer.alloc(length)
    const { bytesRead } = await fh.read(buf, 0, length, start)
    return buf.toString('utf8', 0, bytesRead)
  } finally {
    await fh.close()
  }
}

interface Cached {
  mtimeMs: number
  size: number
  summary: SessionSummary
}

interface Candidate {
  exact: boolean // viene de la carpeta exacta del proyecto, no de una de prefijo
  file: string
  id: string
  mtimeMs: number
  size: number
}

export class ClaudeSessions {
  private readonly readSlice: NonNullable<SessionsDeps['readSlice']>
  private readonly stat: NonNullable<SessionsDeps['stat']>
  private readonly readdir: NonNullable<SessionsDeps['readdir']>
  private readonly cache = new Map<string, Cached>()

  constructor(private readonly deps: SessionsDeps) {
    this.readSlice = deps.readSlice ?? defaultReadSlice
    this.stat = deps.stat ?? ((p) => fsStat(p))
    this.readdir = deps.readdir ?? ((p) => fsReaddir(p))
  }

  async list(root: string | null): Promise<ClaudeSession[]> {
    if (root !== null && root.length > 1) root = root.replace(/\/+$/, '') || '/'
    const dirs = await this.candidateDirs(root)
    const files: Candidate[] = []
    for (const dir of dirs) files.push(...(await this.sessionFiles(dir.path, dir.exact)))
    files.sort((a, b) => b.mtimeMs - a.mtimeMs)
    // El caché solo guarda lo que se vio en el último listado.
    const seen = new Set(files.map((f) => f.file))
    for (const key of this.cache.keys()) if (!seen.has(key)) this.cache.delete(key)

    const limit = root === null ? MAX_TOTAL : MAX_PER_PROJECT
    const out: ClaudeSession[] = []
    for (const f of files) {
      if (out.length >= limit) break
      const summary = await this.summary(f)
      if (!summary) continue
      if (root !== null && !(summary.cwd === null ? f.exact : isInside(summary.cwd, root))) continue
      out.push({
        id: f.id,
        title: cleanText(summary.title ?? summary.lastPrompt ?? '', 120).trim() || NO_TITLE,
        cwd: summary.cwd === null ? null : cleanText(summary.cwd, 1000),
        branch: summary.branch === null ? null : cleanText(summary.branch, 200),
        updatedAt: f.mtimeMs
      })
    }
    return out
  }

  // Con raíz: su carpeta y las que empiezan con ella más «-» (subcarpetas); el
  // `cwd` de cada sesión confirma después, porque «-p-proj-falso» también cabe.
  private async candidateDirs(root: string | null): Promise<{ path: string; exact: boolean }[]> {
    let names: string[]
    try {
      names = await this.readdir(this.deps.projectsDir)
    } catch {
      return []
    }
    if (root !== null) {
      const enc = encodeProjectDir(root)
      names = names.filter((n) => n === enc || n.startsWith(enc + '-'))
    }
    const exact = root === null ? null : encodeProjectDir(root)
    return names.map((n) => ({ path: join(this.deps.projectsDir, n), exact: n === exact }))
  }

  private async sessionFiles(dir: string, exact: boolean): Promise<Candidate[]> {
    let names: string[]
    try {
      names = await this.readdir(dir)
    } catch {
      return []
    }
    const out: Candidate[] = []
    for (const name of names) {
      const m = SESSION_FILE.exec(name)
      if (!m) continue
      const file = join(dir, name)
      try {
        const st = await this.stat(file)
        if (st.isFile())
          out.push({
            file,
            id: m[1] as string,
            exact,
            mtimeMs: st.mtimeMs,
            size: st.size
          })
      } catch {
        // Desapareció entre el listado y el stat: se omite.
      }
    }
    return out
  }

  private async summary(f: Candidate): Promise<SessionSummary | null> {
    const hit = this.cache.get(f.file)
    if (hit && hit.mtimeMs === f.mtimeMs && hit.size === f.size) return hit.summary
    try {
      const summary = await this.read(f)
      this.cache.set(f.file, { mtimeMs: f.mtimeMs, size: f.size, summary })
      return summary
    } catch {
      return null
    }
  }

  private async read(f: Candidate): Promise<SessionSummary> {
    const start = Math.max(0, f.size - TAIL_BYTES)
    const tailLines = (await this.readSlice(f.file, start, f.size - start)).split('\n')
    // Un trozo que empieza a mitad del archivo arranca a mitad de línea.
    if (start > 0) tailLines.shift()
    const s = summarizeSessionLines(tailLines)
    if (start > 0 && (!s.title || !s.cwd)) {
      const head = summarizeSessionLines((await this.readSlice(f.file, 0, HEAD_BYTES)).split('\n'))
      return {
        title: s.title ?? head.title,
        lastPrompt: s.lastPrompt ?? head.lastPrompt,
        cwd: s.cwd ?? head.cwd,
        branch: s.branch ?? head.branch
      }
    }
    return s
  }
}

function isInside(cwd: string | null, root: string): boolean {
  if (cwd === null) return false
  const base = root.length > 1 ? root.replace(/\/+$/, '') : root
  return cwd === base || cwd.startsWith(base === '/' ? '/' : base + '/')
}
