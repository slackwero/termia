import type { ConsoleId } from '../../shared/types'
import type { Exposure } from '../../shared/ports'

export interface ParsedListen {
  port: number
  pid: number
  process: string
  addresses: string[]
}

const MAX_CLIMB = 64

// lsof escapa los bytes raros de los nombres como \xNN (p. ej. «Google\x20Chrome»).
function decodeLsof(s: string): string {
  return s.replace(/(?:\\x[0-9a-fA-F]{2})+/g, (run) =>
    Buffer.from(run.replace(/\\x/g, ''), 'hex').toString('utf8')
  )
}

// Lee `lsof -F pcn`: líneas `p<pid>`, `c<comando>` y `n<dirección>:<puerto>`.
// Un proceso puede escuchar en varias direcciones el mismo puerto (IPv4 e IPv6):
// se juntan en una sola entrada por (pid, puerto). Otras líneas (`f<fd>`) se ignoran.
export function parseLsofListen(stdout: string): ParsedListen[] {
  const found = new Map<string, ParsedListen>()
  let pid: number | null = null
  let comm = ''
  for (const line of stdout.split('\n')) {
    const tag = line[0]
    const value = line.slice(1).trimEnd()
    if (tag === 'p') {
      pid = /^\d+$/.test(value) ? Number(value) : null
      comm = ''
    } else if (tag === 'c') {
      comm = decodeLsof(value)
    } else if (tag === 'n' && pid !== null) {
      const m = /^(.*):(\d{1,5})$/.exec(value)
      if (!m) continue
      const port = Number(m[2])
      if (port < 1 || port > 65535) continue
      const key = `${pid}:${port}`
      const entry = found.get(key) ?? { port, pid, process: comm, addresses: [] }
      if (!entry.process) entry.process = comm
      if (!entry.addresses.includes(m[1]!)) entry.addresses.push(m[1]!)
      found.set(key, entry)
    }
  }
  return [...found.values()].sort((a, b) => a.port - b.port || a.pid - b.pid)
}

const ALL = new Set(['*', '0.0.0.0', '[::]'])
const LOCAL = new Set(['127.0.0.1', '[::1]'])

export function exposureOf(addresses: string[]): Exposure {
  if (addresses.some((a) => ALL.has(a))) return 'all'
  if (addresses.length > 0 && addresses.every((a) => LOCAL.has(a))) return 'local'
  return 'address'
}

// Sube por el árbol de procesos hasta dar con la shell de una consola de TermIA.
export function consoleForPid(
  pid: number,
  parents: Map<number, { ppid: number }>,
  shells: Map<ConsoleId, number>
): ConsoleId | null {
  const byPid = new Map<number, ConsoleId>()
  for (const [id, shellPid] of shells) byPid.set(shellPid, id)
  let current = pid
  for (let i = 0; i < MAX_CLIMB; i++) {
    const id = byPid.get(current)
    if (id !== undefined) return id
    const parent = parents.get(current)
    if (!parent || parent.ppid === current || parent.ppid <= 0) return null
    current = parent.ppid
  }
  return null
}
