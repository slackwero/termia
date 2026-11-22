import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { runCommand } from '../../src/main/exec/run'
import { GitStatusReader } from '../../src/main/git/GitStatusReader'

const base = realpathSync(mkdtempSync(join(tmpdir(), 'termia-git-')))
afterAll(() => rmSync(base, { recursive: true, force: true }))

const env = { PATH: process.env.PATH ?? '/usr/bin:/bin', HOME: base }
const git = (cwd: string, ...args: string[]): string =>
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args], {
    cwd, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe']
  })
const reader = () => new GitStatusReader({ run: runCommand, env: async () => env })

let n = 0
function repo(): string {
  const d = join(base, `r${n++}`)
  execFileSync('mkdir', ['-p', d])
  git(d, 'init', '-q', '-b', 'main')
  writeFileSync(join(d, 'a.txt'), 'uno\n')
  git(d, 'add', '.')
  git(d, 'commit', '-q', '-m', 'inicial')
  return d
}

describe('git (repos reales)', () => {
  it('repo limpio', async () => {
    const d = repo()
    expect(await reader().read(d)).toMatchObject({
      root: d, branch: 'main', staged: 0, unstaged: 0, untracked: 0, conflicts: 0, operation: null, partial: false
    })
  })
  it('sin seguimiento y modificado preparado', async () => {
    const d = repo()
    writeFileSync(join(d, 'nuevo.txt'), 'x')
    writeFileSync(join(d, 'a.txt'), 'dos\n')
    git(d, 'add', 'a.txt')
    expect(await reader().read(d)).toMatchObject({ untracked: 1, staged: 1, unstaged: 0 })
  })
  it('commit suelto', async () => {
    const d = repo()
    git(d, 'checkout', '-q', '--detach')
    const info = await reader().read(d)
    expect(info?.branch).toBeNull()
    expect(info?.commit).toHaveLength(7)
  })
  it('rebase con conflicto', async () => {
    const d = repo()
    git(d, 'checkout', '-q', '-b', 'otra')
    writeFileSync(join(d, 'a.txt'), 'otra\n')
    git(d, 'commit', '-q', '-am', 'otra')
    git(d, 'checkout', '-q', 'main')
    writeFileSync(join(d, 'a.txt'), 'main\n')
    git(d, 'commit', '-q', '-am', 'main')
    git(d, 'checkout', '-q', 'otra')
    expect(() => git(d, 'rebase', 'main')).toThrow()
    expect(await reader().read(d)).toMatchObject({ operation: 'rebase', conflicts: 1 })
  })
  it('una carpeta que no es repo da null', async () => {
    const d = join(base, 'vacia')
    execFileSync('mkdir', ['-p', d])
    expect(await reader().read(d)).toBeNull()
  })
  it('fsmonitor del repo no se ejecuta', async () => {
    const d = repo()
    const pwned = join(base, 'pwned')
    git(d, 'config', 'core.fsmonitor', `/bin/sh -c 'touch ${pwned}'`)
    await reader().read(d)
    expect(existsSync(pwned)).toBe(false)
  })
})
