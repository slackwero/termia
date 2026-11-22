export interface Assertion {
  pid: number
  process: string
  kinds: string[]
  since: string | null
}

const LINE = /^\s*pid (\d+)\((.*?)\):\s*\[[^\]]*\]\s*(\S+)\s+(\w+)\s+named:/

// Lee `pmset -g assertions`: solo la sección «Listed by owning process», con las
// aserciones de un mismo pid juntas. Lo que sigue a «Kernel Assertions» y las
// líneas de detalle (p. ej. «Timeout will fire…») se ignoran.
export function parseAssertions(stdout: string): Assertion[] {
  const byPid = new Map<number, Assertion>()
  let inList = false
  for (const line of stdout.split('\n')) {
    if (/^\s*Listed by owning process:/.test(line)) {
      inList = true
      continue
    }
    if (/^\s*Kernel Assertions:/.test(line)) break
    if (!inList) continue
    const m = LINE.exec(line)
    if (!m) continue
    const pid = Number(m[1])
    const kind = m[4]!
    const found = byPid.get(pid)
    if (found) {
      if (!found.kinds.includes(kind)) found.kinds.push(kind)
    } else {
      byPid.set(pid, { pid, process: m[2]!, kinds: [kind], since: m[3]! })
    }
  }
  return [...byPid.values()]
}

// Lee `ps -axo pid=,ppid=,comm=`: pid → padre y nombre del programa.
export function parsePsParents(stdout: string): Map<number, { ppid: number; comm: string }> {
  const out = new Map<number, { ppid: number; comm: string }>()
  for (const line of stdout.split('\n')) {
    const m = /^\s*(\d+)\s+(\d+)\s+(.+?)\s*$/.exec(line)
    if (m) out.set(Number(m[1]), { ppid: Number(m[2]), comm: m[3]! })
  }
  return out
}
