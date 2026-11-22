import { spawn } from 'node:child_process'
import type { AwakeHolder } from '../../shared/system'
import { cleanText } from '../../shared/sanitize'
import type { runCommand } from '../exec/run'
import { InvalidInputError } from '../validate'
import { childBaseEnv } from '../pty/shellEnv'
import { parseAssertions, parsePsParents } from './pmset'

export interface CaffeinateHandle {
  pid: number
  kill(): void
  onExit(cb: () => void): void
}

// El `caffeinate` propio: con `-w` se apaga solo si el proceso vigilado termina
// o se cae. Por omisión vigila a TermIA.
export function spawnCaffeinate(watchPid: number): CaffeinateHandle {
  const child = spawn('/usr/bin/caffeinate', ['-dims', '-w', String(watchPid)], { stdio: 'ignore', shell: false, env: childBaseEnv(process.env) })
  child.on('error', () => undefined)
  return {
    pid: child.pid ?? -1,
    kill: () => {
      try {
        child.kill('SIGTERM')
      } catch {
        // ya terminó
      }
    },
    onExit: (cb) => {
      child.once('exit', cb)
      child.once('error', cb)
    }
  }
}

const TIMEOUT_MS = 5000

const baseName = (s: string): string => s.slice(s.lastIndexOf('/') + 1)

export class CaffeinateManager {
  private child: CaffeinateHandle | null = null
  private last: AwakeHolder[] = []

  constructor(
    private readonly d: {
      spawnCaffeinate: (watchPid: number) => CaffeinateHandle
      run: typeof runCommand
      // Entorno de los programas externos (sin variables internas de TermIA).
      env: () => Promise<Record<string, string>>
      // El proceso que `caffeinate -w` vigila: TermIA.
      selfPid: number
      // Se llama cuando el caffeinate propio termina por su cuenta.
      onChange?: () => void
    }
  ) {}

  isOn(): boolean {
    return this.child !== null
  }

  setOn(on: boolean): void {
    if (on === this.isOn()) return
    if (!on) {
      this.child?.kill()
      this.child = null
      return
    }
    let handle: CaffeinateHandle
    try {
      handle = this.d.spawnCaffeinate(this.d.selfPid)
    } catch {
      return
    }
    this.child = handle
    handle.onExit(() => {
      if (this.child !== handle) return
      this.child = null
      this.d.onChange?.()
    })
  }

  // Quién mantiene despierta la Mac (solo lectura). Un `caffeinate` cuyo padre es
  // launchd (PID 1) y que no es el propio se marca huérfano.
  async holders(): Promise<AwakeHolder[]> {
    const env = await this.d.env()
    const [pm, ps] = await Promise.all([
      this.d.run('/usr/bin/pmset', ['-g', 'assertions'], { timeoutMs: TIMEOUT_MS, env }),
      this.d.run('/bin/ps', ['-axo', 'pid=,ppid=,comm='], { timeoutMs: TIMEOUT_MS, env })
    ])
    if (pm.code !== 0) {
      this.last = []
      return []
    }
    const parents = ps.code === 0 ? parsePsParents(ps.stdout) : new Map()
    const ownPid = this.child?.pid ?? null
    this.last = parseAssertions(pm.stdout).map((a) => {
      const info = parents.get(a.pid)
      const parentComm = info ? parents.get(info.ppid)?.comm ?? (info.ppid === 1 ? 'launchd' : null) : null
      const own = a.pid === ownPid
      const isCaffeinate = baseName(a.process) === 'caffeinate'
      return {
        pid: a.pid,
        process: cleanText(a.process, 80),
        kinds: a.kinds.map((k) => cleanText(k, 60)),
        since: a.since === null ? null : cleanText(a.since, 20),
        parent: parentComm === null ? null : cleanText(baseName(parentComm), 80),
        orphan: isCaffeinate && !own && info?.ppid === 1,
        own
      }
    })
    return this.last
  }

  // Solo termina un `caffeinate` huérfano que apareció en el último `holders()`.
  async terminate(pid: number): Promise<void> {
    const target = this.last.find((h) => h.pid === pid)
    if (!target || !target.orphan || target.own || baseName(target.process) !== 'caffeinate') {
      throw new InvalidInputError('Solo se puede terminar un caffeinate huérfano')
    }
    const r = await this.d.run('/bin/kill', ['-TERM', String(pid)], { timeoutMs: TIMEOUT_MS, env: await this.d.env() })
    if (r.error !== null || r.code !== 0) throw new Error(`No se pudo terminar el proceso ${pid}`)
    this.last = this.last.filter((h) => h.pid !== pid)
  }

  dispose(): void {
    this.child?.kill()
    this.child = null
  }
}
