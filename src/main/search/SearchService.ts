import { spawn as nodeSpawn, type ChildProcess } from 'node:child_process'
import { isTooBroad } from '../../shared/rootRules'
import { MAX_MATCHES, type SearchRequest, type SearchResult } from '../../shared/search'
import type { RootRegistry } from '../files/RootRegistry'
import { rgArgs } from './rgArgs'
import { parseRgJson } from './rgJson'

export interface SearchServiceDeps {
  // Ruta del binario de ripgrep; null si no se pudo localizar.
  rgPath: string | null
  roots: RootRegistry
  home: string
  spawn?: typeof nodeSpawn
  timeoutMs?: number
  // Entorno de los programas externos (el PATH de la shell de login).
  env?: () => Promise<Record<string, string>>
}

const DEFAULT_TIMEOUT_MS = 30_000
const MAX_STDERR = 8192

interface Running {
  child: ChildProcess | null
  finish: (r: SearchResult) => void
}

// Busca texto en una raíz permitida con ripgrep, lanzado sin shell. Cada
// búsqueda tiene un id para poder cancelarla.
export class SearchService {
  private readonly running = new Map<string, Running>()
  private readonly spawn: typeof nodeSpawn
  private readonly timeoutMs: number

  constructor(private readonly deps: SearchServiceDeps) {
    this.spawn = deps.spawn ?? nodeSpawn
    this.timeoutMs = deps.timeoutMs ?? DEFAULT_TIMEOUT_MS
  }

  async search(id: string, r: SearchRequest): Promise<SearchResult> {
    const rgPath = this.deps.rgPath
    if (rgPath === null) return { status: 'no-rg' }
    if (isTooBroad(r.root, this.deps.home)) return { status: 'too-broad' }

    // Una búsqueda nueva con el mismo id reemplaza a la anterior.
    this.cancel(id)

    return new Promise<SearchResult>((resolve) => {
      let done = false
      let timer: NodeJS.Timeout | null = null
      const entry: Running = {
        child: null,
        finish: (res) => {
          if (done) return
          done = true
          if (timer) clearTimeout(timer)
          if (this.running.get(id) === entry) this.running.delete(id)
          // Si el proceso sigue vivo (cancelación, límite, tiempo), se mata.
          if (entry.child && res.status !== 'ok' && res.status !== 'invalid-regex') this.kill(entry.child)
          resolve(res)
        }
      }
      this.running.set(id, entry)

      void (async () => {
        try {
          if (!(await this.deps.roots.isAllowed(r.root))) return entry.finish({ status: 'not-allowed' })
          if (done) return // se canceló mientras se comprobaba la raíz
          const env = this.deps.env ? await this.deps.env() : (process.env as Record<string, string>)
          if (done) return

          let child: ChildProcess
          try {
            child = this.spawn(rgPath, rgArgs(r), { cwd: r.root, env, stdio: ['ignore', 'pipe', 'pipe'], shell: false })
          } catch {
            return entry.finish({ status: 'no-rg' })
          }
          entry.child = child
          timer = setTimeout(() => entry.finish({ status: 'timeout' }), this.timeoutMs)

          const lines: string[] = []
          let pending = ''
          let matches = 0
          let stderr = ''

          child.stdout?.setEncoding('utf8')
          child.stdout?.on('data', (chunk: string) => {
            if (done) return
            pending += chunk
            let nl: number
            while ((nl = pending.indexOf('\n')) >= 0) {
              const line = pending.slice(0, nl)
              pending = pending.slice(nl + 1)
              if (line.length === 0) continue
              lines.push(line)
              if (line.startsWith('{"type":"match"')) matches++
              if (matches > MAX_MATCHES) {
                // Ya hay de sobra: se detiene rg y se entrega lo leído.
                entry.finish({ status: 'ok', ...parseRgJson(lines, MAX_MATCHES) })
                this.kill(child)
                return
              }
            }
          })
          child.stderr?.setEncoding('utf8')
          child.stderr?.on('data', (chunk: string) => {
            if (stderr.length < MAX_STDERR) stderr += chunk
          })
          child.on('error', () => entry.finish({ status: 'no-rg' }))
          child.on('close', (code: number | null) => {
            if (pending.length > 0) lines.push(pending)
            // Código 2 con un error de sintaxis: la regex no es válida. Otros 2
            // (un archivo ilegible, por ejemplo) no impiden entregar lo hallado.
            if (code === 2 && /regex parse error|error parsing regex/i.test(stderr)) {
              return entry.finish({ status: 'invalid-regex' })
            }
            entry.finish({ status: 'ok', ...parseRgJson(lines, MAX_MATCHES) })
          })
        } catch {
          entry.finish({ status: 'no-rg' })
        }
      })()
    })
  }

  cancel(id: string): void {
    this.running.get(id)?.finish({ status: 'canceled' })
  }

  cancelAll(): void {
    for (const id of [...this.running.keys()]) this.cancel(id)
  }

  private kill(child: ChildProcess): void {
    try {
      child.kill('SIGKILL')
    } catch {
      // ya terminó
    }
  }
}
