import { describe, expect, it } from 'vitest'
import { parsePorcelainV2 } from '../../src/main/git/parseStatus'

const head = [
  '# branch.oid 1234567890abcdef',
  '# branch.head main',
  '# branch.upstream origin/main',
  '# branch.ab +39 -2'
].join('\n')

describe('parsePorcelainV2', () => {
  it('lee rama, commit, upstream y adelanto/atraso', () => {
    const r = parsePorcelainV2(head + '\n')
    expect(r).toMatchObject({ branch: 'main', commit: '1234567', upstream: 'origin/main', ahead: 39, behind: 2 })
  })
  it('cuenta preparados, sin preparar, conflictos y sin seguimiento', () => {
    const out = [
      head,
      '1 M. N... 100644 100644 100644 aaa bbb a.ts',
      '1 .M N... 100644 100644 100644 aaa bbb b.ts',
      '1 MM N... 100644 100644 100644 aaa bbb c.ts',
      '2 R. N... 100644 100644 100644 aaa bbb R100 d.ts\told.ts',
      'u UU N... 100644 100644 100644 100644 aaa bbb ccc e.ts',
      '? nuevo.ts'
    ].join('\n')
    const r = parsePorcelainV2(out)
    expect(r.staged).toBe(3)
    expect(r.unstaged).toBe(2)
    expect(r.conflicts).toBe(1)
    expect(r.untracked).toBe(1)
  })
  it('un commit suelto no tiene rama', () => {
    expect(parsePorcelainV2('# branch.oid abcdef1234\n# branch.head (detached)\n').branch).toBeNull()
  })
  it('sin branch.ab queda en cero y sin upstream', () => {
    const r = parsePorcelainV2('# branch.oid abcdef1234\n# branch.head main\n')
    expect(r).toMatchObject({ ahead: 0, behind: 0, upstream: null })
  })
  it('un repo sin commits no tiene commit', () => {
    expect(parsePorcelainV2('# branch.oid (initial)\n# branch.head main\n').commit).toBeNull()
  })
})
