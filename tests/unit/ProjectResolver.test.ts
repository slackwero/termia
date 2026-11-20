import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ProjectResolver, defaultRunGit } from '../../src/main/projects/ProjectResolver'

function tmp(): string {
  return realpathSync(mkdtempSync(join(tmpdir(), 'termia-proj-')))
}

afterEach(() => vi.useRealTimers())

describe('ProjectResolver', () => {
  it('dentro de un repo devuelve la raíz', async () => {
    const base = tmp()
    const repo = join(base, 'repo')
    mkdirSync(join(repo, 'src', 'a'), { recursive: true })
    execFileSync('git', ['init', '-q', repo])
    const r = new ProjectResolver({ runGit: defaultRunGit, home: base })
    expect(await r.resolve(join(repo, 'src', 'a'))).toEqual({ root: repo, name: 'repo', inRepo: true })
  })

  it('fuera de un repo usa la carpeta', async () => {
    const dir = join(tmp(), 'suelta')
    mkdirSync(dir)
    const r = new ProjectResolver({ runGit: defaultRunGit, home: '/Users/ana' })
    expect(await r.resolve(dir)).toEqual({ root: dir, name: 'suelta', inRepo: false })
  })

  it('la carpeta personal se llama ~', async () => {
    const home = tmp()
    const r = new ProjectResolver({ runGit: async () => null, home })
    expect(await r.resolve(home)).toEqual({ root: home, name: '~', inRepo: false })
  })

  it('si git se pasa del tiempo, usa la carpeta', async () => {
    vi.useFakeTimers()
    const r = new ProjectResolver({ runGit: () => new Promise(() => {}), home: '/Users/ana' })
    const pending = r.resolve('/Users/ana/lento')
    await vi.advanceTimersByTimeAsync(1500)
    expect(await pending).toEqual({ root: '/Users/ana/lento', name: 'lento', inRepo: false })
  })

  it('guarda en caché por carpeta', async () => {
    const runGit = vi.fn(async () => '/Users/ana/p')
    const r = new ProjectResolver({ runGit, home: '/Users/ana' })
    await r.resolve('/Users/ana/p/src')
    await r.resolve('/Users/ana/p/src')
    expect(runGit).toHaveBeenCalledTimes(1)
  })
})
