import { spawn as nodeSpawn, type ChildProcess } from 'node:child_process'
import { isTooBroad } from '../../shared/rootRules'
import { MAX_MATCHES, SEARCH_TIMEOUT_MS, type SearchRequest, type SearchResult } from '../../shared/search'
import type { RootRegistry } from '../files/RootRegistry'
import { rgArgs } from './rgArgs'
import { RgJsonCollector } from './rgJson'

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

const MAX_STDERR = 8192

// Lo que dice rg cuando la expresión no sirve: un error de sintaxis, un \n
// literal sin --multiline o una expresión que pasa de su tamaño máximo.
const REGEX_ERRORS = [/regex parse error/i, /error parsing regex/i, /not allowed in a regex/i, /size limit/i]
// La línea de error de un archivo: «rg: ./ruta: motivo». rg busca en `.`, así que
// toda ruta empieza con «./» (o es «.»), y esa ruta puede decir cualquier cosa.
const FILE_ERROR = /^rg: \.(\/|:)/

// Si rg rechazó la expresión. Se miran solo sus mensajes propios, descartando
// antes los errores de archivos: un «./regex/cerrado.txt: Permission denied» no
// es una expresión inválida.
export function isRegexError(stderr: string): boolean {
  const own = stderr
    .split('\n')
    .filter((line) => !FILE_ERROR.test(line))
    .join('\n')
  return REGEX_ERRORS.some((re) => re.test(own))
}
// Una línea de `--json` más larga que esto (una línea minificada con muchas
// coincidencias, por ejemplo) se descarta sin juntarla ni procesarla: solo se cuenta.
// Se mide sobre el JSON, que suma unos 60 bytes por coincidencia: con una búsqueda
// de una letra, una línea de 40 KB ya pesa cientos de KB.
export const MAX_LINE_BYTES = 1024 * 1024
// Pasado este total de salida retenida (lo procesado; lo descartado solo se recorre
// y lo acota el plazo de la búsqueda), se detiene rg y se entrega lo leído como truncado.
export const MAX_OUTPUT_BYTES = 32 * 1024 * 1024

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
    this.timeoutMs = deps.timeoutMs ?? SEARCH_TIMEOUT_MS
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
      // El plazo cuenta desde aquí: comprobar la raíz y esperar el entorno también gastan de él.
      timer = setTimeout(() => entry.finish({ status: 'timeout' }), this.timeoutMs)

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

          // Cada línea se procesa al llegar: solo se guardan las coincidencias.
          // La salida se lee en bytes y nada crece sin tope: la línea en curso
          // hasta MAX_LINE_BYTES y el total hasta MAX_OUTPUT_BYTES.
          const collector = new RgJsonCollector(MAX_MATCHES)
          let parts: Buffer[] = []
          let partsLen = 0
          let tooLong = false
          let skipped = 0
          let retained = 0
          let stderr = ''

          const result = (cut: boolean): SearchResult => {
            const parsed = collector.result()
            return { status: 'ok', ...parsed, truncated: parsed.truncated || cut, ...(skipped > 0 ? { skipped } : {}) }
          }
          // Se detiene rg y se entrega lo leído.
          const stop = (cut: boolean): void => {
            entry.finish(result(cut))
            this.kill(child)
          }
          // Termina la línea en curso: se procesa o, si era demasiado larga, se cuenta.
          // Con --json, solo una coincidencia trae una línea así de larga.
          const endLine = (): void => {
            if (tooLong) skipped++
            else if (partsLen > 0) {
              retained += partsLen
              collector.push((parts.length === 1 ? parts[0]! : Buffer.concat(parts, partsLen)).toString('utf8'))
            }
            parts = []
            partsLen = 0
            tooLong = false
          }

          child.stdout?.on('data', (chunk: Buffer) => {
            if (done) return
            let from = 0
            while (from < chunk.length) {
              const nl = chunk.indexOf(0x0a, from)
              const to = nl === -1 ? chunk.length : nl
              if (!tooLong) {
                if (partsLen + (to - from) > MAX_LINE_BYTES) {
                  // Lo juntado de esta línea se suelta: el resto solo se recorre.
                  tooLong = true
                  parts = []
                  partsLen = 0
                } else if (to > from) {
                  parts.push(chunk.subarray(from, to))
                  partsLen += to - from
                }
              }
              if (nl === -1) break
              endLine()
              from = nl + 1
              // Ya hay de sobra.
              if (collector.full) return stop(false)
            }
            if (retained > MAX_OUTPUT_BYTES) stop(true)
          })
          child.stderr?.setEncoding('utf8')
          child.stderr?.on('data', (chunk: string) => {
            if (stderr.length < MAX_STDERR) stderr += chunk
          })
          child.on('error', () => entry.finish({ status: 'no-rg' }))
          child.on('close', (code: number | null) => {
            if (done) return
            endLine()
            // Con la búsqueda literal (-F) no hay expresión que pueda ser inválida.
            if (code === 2 && r.regex && isRegexError(stderr)) return entry.finish({ status: 'invalid-regex' })
            // Sin código (lo mató una señal externa) o con uno que rg no usa: falló.
            if (code === null || code > 2) return entry.finish({ status: 'failed' })
            // Otro 2 (un archivo ilegible, por ejemplo) no impide entregar lo hallado;
            // sin nada hallado, no se puede decir que no hay coincidencias.
            if (code === 2) {
              const parsed = collector.result()
              if (parsed.total === 0 && skipped === 0) return entry.finish({ status: 'failed' })
            }
            entry.finish(result(false))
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
