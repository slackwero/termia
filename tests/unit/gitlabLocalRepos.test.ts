import { describe, expect, it } from 'vitest'
import type { RunResult } from '../../src/main/exec/run'
import { gitlabProjectFromRemote, LocalRepos } from '../../src/main/gitlab/localRepos'

const ok = (stdout: string): RunResult => ({ code: 0, stdout, stderr: '', timedOut: false, canceled: false, error: null })
const fail = (): RunResult => ({ code: 1, stdout: '', stderr: '', timedOut: false, canceled: false, error: null })

describe('gitlabProjectFromRemote', () => {
  it.each([
    ['git@gitlab.com:grupo/sub/api-pagos.git', 'grupo/sub/api-pagos'],
    ['ssh://git@gitlab.com/grupo/api-pagos.git', 'grupo/api-pagos'],
    ['ssh://git@gitlab.com:22/grupo/api-pagos', 'grupo/api-pagos'],
    ['https://gitlab.com/grupo/api-pagos.git', 'grupo/api-pagos'],
    ['https://gitlab.com/grupo/api-pagos/', 'grupo/api-pagos'],
    ['https://GitLab.com/grupo/api-pagos', 'grupo/api-pagos']
  ])('acepta %s', (url, out) => {
    expect(gitlabProjectFromRemote(url)).toBe(out)
  })

  it.each([
    'git@github.com:grupo/api.git',
    'https://gitlab.com/solo-uno',
    'https://gitlab.com/grupo/../otro',
    'https://usuario:clave@gitlab.com/grupo/api.git',
    'https://gitlab.com.evil.example/grupo/api',
    '',
    'no es una url',
    'https://gitlab.com/grupo/mal%E0%A4%A'
  ])('rechaza %s', (url) => {
    expect(gitlabProjectFromRemote(url)).toBeNull()
  })
})

interface Call {
  args: string[]
}

function make(answers: (args: string[]) => RunResult, opts: { dirs?: Set<string>; now?: () => number } = {}) {
  const calls: Call[] = []
  const repos = new LocalRepos({
    run: async (_file, args) => {
      calls.push({ args })
      return answers(args)
    },
    env: async () => ({}),
    now: opts.now,
    isDir: async (p) => (opts.dirs ? opts.dirs.has(p) : true)
  })
  return { repos, calls }
}

const standard = (args: string[]): RunResult => {
  if (args.includes('--show-toplevel')) return ok('/u/vecinos/api-pagos\n')
  if (args.includes('--get-regexp')) return ok('remote.respaldo.url git@gitlab.com:grupo/respaldo.git\nremote.origin.url git@gitlab.com:grupo/api-pagos.git\n')
  if (args.includes('symbolic-ref')) return ok('dev\n')
  return fail()
}

describe('LocalRepos.resolve', () => {
  it('prefiere origin y da la raíz y la rama', async () => {
    const { repos } = make(standard)
    expect(await repos.resolve('/u/vecinos/api-pagos/src/app.py')).toEqual({ root: '/u/vecinos/api-pagos', branch: 'dev', project: 'grupo/api-pagos' })
  })

  it('sin origin, toma el primer remote de gitlab.com', async () => {
    const { repos } = make((args) =>
      args.includes('--get-regexp') ? ok('remote.gh.url git@github.com:a/b.git\nremote.lab.url https://gitlab.com/grupo/otro.git\n') : standard(args)
    )
    expect((await repos.resolve('/u/vecinos/api-pagos'))?.project).toBe('grupo/otro')
  })

  it('sin remote de gitlab.com da project null', async () => {
    const { repos } = make((args) => (args.includes('--get-regexp') ? ok('remote.origin.url git@github.com:a/b.git\n') : standard(args)))
    expect((await repos.resolve('/u/vecinos/api-pagos'))?.project).toBeNull()
  })

  it('en un commit suelto la rama es null', async () => {
    const { repos } = make((args) => (args.includes('symbolic-ref') ? fail() : standard(args)))
    expect((await repos.resolve('/u/vecinos/api-pagos'))?.branch).toBeNull()
  })

  it('fuera de un repo da null', async () => {
    const { repos } = make(() => fail())
    expect(await repos.resolve('/u/suelta')).toBeNull()
  })

  it('sube hasta una carpeta que existe', async () => {
    const { repos, calls } = make(standard, { dirs: new Set(['/u/vecinos/api-pagos']) })
    await repos.resolve('/u/vecinos/api-pagos/borrado/archivo.ts')
    const top = calls.find((c) => c.args.includes('--show-toplevel'))!
    expect(top.args.slice(0, 2)).toEqual(['-C', '/u/vecinos/api-pagos'])
  })

  it('una ruta sin ninguna carpeta que exista da null sin correr git', async () => {
    const { repos, calls } = make(standard, { dirs: new Set() })
    expect(await repos.resolve('/no/existe')).toBeNull()
    expect(calls).toHaveLength(0)
  })

  it('guarda en caché 30 s', async () => {
    let t = 0
    const { repos, calls } = make(standard, { now: () => t })
    await repos.resolve('/u/vecinos/api-pagos')
    t = 29_000
    await repos.resolve('/u/vecinos/api-pagos')
    expect(calls.filter((c) => c.args.includes('--show-toplevel'))).toHaveLength(1)
    t = 31_000
    await repos.resolve('/u/vecinos/api-pagos')
    expect(calls.filter((c) => c.args.includes('--show-toplevel'))).toHaveLength(2)
  })

  it('solo corre rev-parse, config --get-regexp y symbolic-ref', async () => {
    const { repos, calls } = make(standard)
    await repos.resolve('/u/vecinos/api-pagos')
    for (const c of calls) {
      expect(c.args[0]).toBe('-C')
      expect(['rev-parse', 'config', 'symbolic-ref']).toContain(c.args[2])
    }
  })
})
