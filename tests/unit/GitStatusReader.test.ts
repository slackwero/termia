import { describe, expect, it } from 'vitest'
import type { RunResult } from '../../src/main/exec/run'
import { GitStatusReader } from '../../src/main/git/GitStatusReader'

const ok = (stdout: string): RunResult => ({ code: 0, stdout, stderr: '', timedOut: false, canceled: false, error: null })
const fail: RunResult = { code: 128, stdout: '', stderr: 'no', timedOut: false, canceled: false, error: null }
const timeout: RunResult = { code: null, stdout: '', stderr: '', timedOut: true, canceled: false, error: null }
const STATUS_OUT = '# branch.oid 1234567890\n# branch.head main\n? x\n'

function setup(opts: { files?: Record<string, string>; status?: RunResult; repo?: boolean } = {}) {
  const calls: Array<{ args: string[]; timeoutMs: number }> = []
  let t = 1000
  const files = opts.files ?? {}
  const reader = new GitStatusReader({
    run: async (_f, args, o) => {
      calls.push({ args, timeoutMs: o.timeoutMs })
      if (args.includes('--show-toplevel')) return opts.repo === false ? fail : args[1] === '/otra' ? ok('/otra\n/otra/.git\n') : ok('/r\n/r/.git\n')
      if (args.includes('--abbrev-ref')) return ok('feature\n')
      return opts.status ?? ok(STATUS_OUT)
    },
    env: async () => ({ PATH: '/usr/bin' }),
    now: () => t,
    exists: async (p) => Object.keys(files).some((k) => k === p || k.startsWith(p + '/')),
    readText: async (p) => files[p] ?? null
  })
  const statusCalls = () => calls.filter((c) => c.args.includes('status')).length
  return { reader, calls, statusCalls, advance: (ms: number) => (t += ms) }
}

describe('GitStatusReader', () => {
  it('corre status con las opciones seguras y el tiempo límite', async () => {
    const { reader, calls } = setup()
    const info = await reader.read('/r/sub')
    expect(info).toMatchObject({ root: '/r', branch: 'main', untracked: 1, partial: false })
    const status = calls.find((c) => c.args.includes('status'))!
    expect(status.args).toEqual([
      '--no-optional-locks', '-c', 'core.fsmonitor=false', '-c', 'core.untrackedCache=false',
      '-C', '/r', 'status', '--porcelain=v2', '--branch'
    ])
    expect(status.timeoutMs).toBe(3000)
    expect(calls[0]).toEqual({
      args: ['-C', '/r/sub', 'rev-parse', '--show-toplevel', '--absolute-git-dir'],
      timeoutMs: 1500
    })
  })
  it('devuelve null si no es un repo', async () => {
    expect(await setup({ repo: false }).reader.read('/x')).toBeNull()
  })
  it('dos lecturas en menos de 1 s corren status una vez', async () => {
    const s = setup()
    await s.reader.read('/r')
    s.advance(500)
    await s.reader.read('/r')
    expect(s.statusCalls()).toBe(1)
    s.advance(600)
    await s.reader.read('/r')
    expect(s.statusCalls()).toBe(2)
  })
  it('una lectura fresca dentro de 1 s corre status otra vez', async () => {
    const s = setup()
    await s.reader.read('/r')
    s.advance(300)
    await s.reader.read('/r', { fresh: true })
    expect(s.statusCalls()).toBe(2)
  })
  it('una lectura fresca durante la ventana de 60 s del parcial no relanza status', async () => {
    const s = setup({ status: timeout })
    const a = await s.reader.read('/r')
    s.advance(5000)
    expect(await s.reader.read('/r', { fresh: true })).toBe(a)
    expect(s.statusCalls()).toBe(1)
  })
  it('una lectura fresca salta el caché negativo de 5 s', async () => {
    const s = setup({ status: fail })
    expect(await s.reader.read('/r')).toBeNull()
    s.advance(1000)
    await s.reader.read('/r', { fresh: true })
    expect(s.statusCalls()).toBe(2)
  })
  it('una lectura fresca con status en curso espera y corre uno más', async () => {
    const s = setup()
    const [a, b] = await Promise.all([s.reader.read('/r'), s.reader.read('/r', { fresh: true })])
    expect(a).not.toBeNull()
    expect(b).not.toBeNull()
    expect(s.statusCalls()).toBe(2)
  })
  it('si status vence, guarda el parcial 60 s sin relanzar', async () => {
    const s = setup({ status: timeout })
    const a = await s.reader.read('/r')
    expect(a).toMatchObject({ partial: true, branch: 'feature' })
    s.advance(30_000)
    expect(await s.reader.read('/r')).toBe(a)
    s.advance(29_000)
    await s.reader.read('/r')
    expect(s.statusCalls()).toBe(1)
    s.advance(2000)
    await s.reader.read('/r')
    expect(s.statusCalls()).toBe(2)
  })
  it.each([
    ['rebase-merge', { '/r/.git/rebase-merge/msgnum': '2\n', '/r/.git/rebase-merge/end': '5\n' }, 'rebase', { current: 2, total: 5 }],
    ['rebase-apply', { '/r/.git/rebase-apply/next': '1', '/r/.git/rebase-apply/last': '3' }, 'rebase', { current: 1, total: 3 }],
    ['merge', { '/r/.git/MERGE_HEAD': 'x' }, 'merge', null],
    ['cherry-pick', { '/r/.git/CHERRY_PICK_HEAD': 'x' }, 'cherry-pick', null],
    ['revert', { '/r/.git/REVERT_HEAD': 'x' }, 'revert', null],
    ['bisect', { '/r/.git/BISECT_LOG': 'x' }, 'bisect', null]
  ])('deduce la operación %s', async (_n, files, operation, step) => {
    const info = await setup({ files }).reader.read('/r')
    expect(info).toMatchObject({ operation, step })
  })
  it('sin archivos no hay operación', async () => {
    expect(await setup().reader.read('/r')).toMatchObject({ operation: null, step: null })
  })
  it('limpia la rama y el upstream de caracteres bidi y de ancho cero', async () => {
    const dirty = 'ma\u202ein\u200b'
    const { reader } = setup({ status: ok(`# branch.oid 1234567890\n# branch.head ${dirty}\n# branch.upstream origin/${dirty}\n`) })
    const info = await reader.read('/r')
    expect(info?.branch).toBe('main')
    expect(info?.upstream).toBe('origin/main')
  })
  it('tras un fallo de status no lo relanza durante 5 s', async () => {
    const s = setup({ status: fail })
    expect(await s.reader.read('/r')).toBeNull()
    s.advance(4000)
    expect(await s.reader.read('/r')).toBeNull()
    expect(s.statusCalls()).toBe(1)
    s.advance(1100)
    await s.reader.read('/r')
    expect(s.statusCalls()).toBe(2)
  })
  it('al guardar desaloja las entradas vencidas', async () => {
    const s = setup()
    await s.reader.read('/r')
    s.advance(6000)
    await s.reader.read('/otra')
    expect((s.reader as unknown as { cache: Map<string, unknown> }).cache.size).toBe(1)
  })
})
