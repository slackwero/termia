import type { GitInfo } from '../../shared/git'

export type ParsedStatus = Omit<GitInfo, 'root' | 'operation' | 'step' | 'partial'>

// Lee la salida de `git status --porcelain=v2 --branch`.
export function parsePorcelainV2(stdout: string): ParsedStatus {
  const r: ParsedStatus = {
    branch: null,
    commit: null,
    upstream: null,
    ahead: 0,
    behind: 0,
    staged: 0,
    unstaged: 0,
    untracked: 0,
    conflicts: 0
  }
  for (const line of stdout.split('\n')) {
    if (line.startsWith('# branch.oid ')) {
      const oid = line.slice('# branch.oid '.length).trim()
      r.commit = /^[0-9a-f]{7,}$/i.test(oid) ? oid.slice(0, 7) : null
    } else if (line.startsWith('# branch.head ')) {
      const head = line.slice('# branch.head '.length).trim()
      r.branch = head === '(detached)' || head === '' ? null : head
    } else if (line.startsWith('# branch.upstream ')) {
      r.upstream = line.slice('# branch.upstream '.length).trim() || null
    } else if (line.startsWith('# branch.ab ')) {
      const m = /\+(\d+) -(\d+)/.exec(line)
      if (m) {
        r.ahead = Number(m[1])
        r.behind = Number(m[2])
      }
    } else if (line.startsWith('1 ') || line.startsWith('2 ')) {
      const x = line[2]
      const y = line[3]
      if (x !== undefined && x !== '.') r.staged++
      if (y !== undefined && y !== '.') r.unstaged++
    } else if (line.startsWith('u ')) {
      r.conflicts++
    } else if (line.startsWith('? ')) {
      r.untracked++
    }
  }
  return r
}
