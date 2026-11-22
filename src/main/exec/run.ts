import { spawn } from 'node:child_process'

export interface RunOptions {
  cwd?: string
  env?: Record<string, string>
  timeoutMs: number
  input?: string
  // Tope en bytes por cada flujo de salida.
  maxOutput?: number
  signal?: AbortSignal
}

export interface RunResult {
  code: number | null
  stdout: string
  stderr: string
  timedOut: boolean
  canceled: boolean
  error: string | null
}

const DEFAULT_MAX_OUTPUT = 1024 * 1024

// Cómo matar a cada hijo que sigue vivo, para poder limpiarlos todos al salir.
const running = new Set<() => void>()

// Mata el grupo de procesos de cada programa en curso (al salir de la app).
export function killAllRunning(): void {
  for (const kill of [...running]) {
    try {
      kill()
    } catch {
      // ya terminó
    }
  }
  running.clear()
}

// Ejecuta un programa sin shell, con tiempo límite. Nunca rechaza: los fallos
// vuelven en `error`. Al vencer o cancelar mata todo el grupo de procesos, para
// que los nietos no queden huérfanos.
export function runCommand(file: string, args: string[], o: RunOptions): Promise<RunResult> {
  return new Promise((resolve) => {
    if (!Number.isFinite(o.timeoutMs) || o.timeoutMs <= 0) {
      resolve({ code: null, stdout: '', stderr: '', timedOut: false, canceled: false, error: 'tiempo límite inválido' })
      return
    }
    const max = o.maxOutput ?? DEFAULT_MAX_OUTPUT
    let timedOut = false
    let canceled = false
    let error: string | null = null
    let settled = false
    const out: Buffer[] = []
    const err: Buffer[] = []
    let outLen = 0
    let errLen = 0

    const collect = (chunks: Buffer[], len: number, data: Buffer): number => {
      const room = max - len
      if (room <= 0) return len
      const piece = data.length > room ? data.subarray(0, room) : data
      chunks.push(piece)
      return len + piece.length
    }

    let child: ReturnType<typeof spawn>
    try {
      child = spawn(file, args, { cwd: o.cwd, env: o.env, detached: true, stdio: 'pipe', shell: false })
    } catch (e) {
      resolve({ code: null, stdout: '', stderr: '', timedOut: false, canceled: false, error: (e as Error).message })
      return
    }

    const killGroup = (): void => {
      try {
        if (child.pid) process.kill(-child.pid, 'SIGKILL')
      } catch {
        try {
          child.kill('SIGKILL')
        } catch {
          // ya terminó
        }
      }
    }

    running.add(killGroup)
    const finish = (code: number | null): void => {
      if (settled) return
      settled = true
      running.delete(killGroup)
      clearTimeout(timer)
      clearTimeout(grace)
      o.signal?.removeEventListener('abort', onAbort)
      resolve({
        code,
        stdout: Buffer.concat(out).toString('utf8'),
        stderr: Buffer.concat(err).toString('utf8'),
        timedOut,
        canceled,
        error
      })
    }

    let grace: ReturnType<typeof setTimeout> | undefined
    const timer = setTimeout(() => {
      timedOut = true
      killGroup()
      // No esperamos a que cierren los flujos: un nieto podría tenerlos abiertos.
      finish(null)
    }, o.timeoutMs)

    const onAbort = (): void => {
      canceled = true
      killGroup()
      finish(null)
    }
    if (o.signal?.aborted) onAbort()
    else o.signal?.addEventListener('abort', onAbort, { once: true })

    child.stdout?.on('data', (d: Buffer) => (outLen = collect(out, outLen, d)))
    child.stderr?.on('data', (d: Buffer) => (errLen = collect(err, errLen, d)))
    child.stdin?.on('error', () => undefined)
    child.on('error', (e) => {
      error = e.message
      finish(null)
    })
    child.on('close', (code) => finish(code))
    // Si el programa termina pero un descendiente (p. ej. un demonio recién
    // lanzado) sigue sosteniendo los flujos, no esperamos a que los suelte ni
    // matamos el grupo: damos un margen breve y resolvemos con el código real.
    child.on('exit', (code) => {
      grace = setTimeout(() => {
        child.stdout?.destroy()
        child.stderr?.destroy()
        finish(code)
      }, 200)
    })

    if (o.input !== undefined) child.stdin?.end(o.input)
    else child.stdin?.end()
  })
}
