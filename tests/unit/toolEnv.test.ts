import { mkdirSync, mkdtempSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { createToolEnv, parseMarkedPath } from '../../src/main/exec/toolEnv'
import type { RunResult } from '../../src/main/exec/run'

const ok = (stdout: string): RunResult => ({ code: 0, stdout, stderr: '', timedOut: false, canceled: false, error: null })
const baseEnv = { PATH: '/usr/bin', HOME: '/h', ELECTRON_RUN_AS_NODE: '1', TERMIA_X: '1', CLAUDECODE: '1', CLAUDE_CODE_X: '1' }

describe('parseMarkedPath', () => {
  it('extrae el PATH entre marcas', () => {
    expect(parseMarkedPath('ruido\n__TERMIA_PATH__/a:/b__TERMIA_PATH__\n')).toBe('/a:/b')
  })
  it('devuelve null sin marcas', () => {
    expect(parseMarkedPath('nada')).toBeNull()
  })
})

describe('createToolEnv', () => {
  it('consulta la shell de login una sola vez y limpia el entorno', async () => {
    const run = vi.fn(async () => ok('x\n__TERMIA_PATH__/login/bin:/usr/bin__TERMIA_PATH__\n'))
    const t = createToolEnv({ shell: '/bin/zsh', baseEnv, home: '/h', run })
    const a = await t.env()
    await t.env()
    expect(run).toHaveBeenCalledTimes(1)
    const call = run.mock.calls[0] as unknown as [string, string[], { timeoutMs: number }]
    expect(call[0]).toBe('/bin/zsh')
    expect(call[1]).toEqual(['-l', '-i', '-c', 'printf "\\n__TERMIA_PATH__%s__TERMIA_PATH__\\n" "$PATH"'])
    expect(call[2].timeoutMs).toBe(5000)
    expect(a.PATH).toBe('/login/bin:/usr/bin')
    for (const k of ['ELECTRON_RUN_AS_NODE', 'TERMIA_X', 'CLAUDECODE', 'CLAUDE_CODE_X']) expect(a[k]).toBeUndefined()
  })
  it('si falla, usa el PATH del proceso más los directorios habituales', async () => {
    const run = vi.fn(async () => ({ ...ok(''), code: 1, error: 'boom' }))
    const t = createToolEnv({ shell: '/bin/zsh', baseEnv, home: '/h', run })
    expect((await t.env()).PATH).toBe('/usr/bin:/opt/homebrew/bin:/usr/local/bin:/h/.local/bin')
  })
  it('resolve avisa si no encuentra el programa', async () => {
    const t = createToolEnv({ shell: '/bin/zsh', baseEnv, home: '/h', run: async () => ok('') })
    expect(await t.resolve(['nope'])).toEqual({ error: 'No encontré «nope» en el PATH' })
  })
  it('resolve acepta rutas ejecutables tal cual', async () => {
    const t = createToolEnv({ shell: '/bin/zsh', baseEnv, home: '/h', run: async () => ok('') })
    expect(await t.resolve(['/bin/echo', 'x'])).toEqual({ file: '/bin/echo', args: ['x'] })
    expect(await t.which('/no/existe')).toBeNull()
  })
  it('which encuentra un nombre por el PATH, ignora directorios y rutas relativas', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'termia-which-'))
    mkdirSync(join(dir, 'herr'))
    symlinkSync('/bin/echo', join(dir, 'real'))
    const env = { ...baseEnv, PATH: `relativo:${dir}` }
    const t = createToolEnv({ shell: '/bin/zsh', baseEnv: env, home: '/h', run: async () => ok(`__TERMIA_PATH__relativo:${dir}__TERMIA_PATH__`) })
    expect(await t.which('real')).toBe(join(dir, 'real'))
    expect(await t.which('herr')).toBeNull()
  })
})
