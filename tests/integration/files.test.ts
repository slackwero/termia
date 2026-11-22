import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { FileService, gitIgnoredNames, hashOf } from '../../src/main/files/FileService'
import type { RootRegistry } from '../../src/main/files/RootRegistry'
import { runCommand } from '../../src/main/exec/run'

const base = realpathSync(mkdtempSync(join(tmpdir(), 'termia-files-')))
afterAll(() => rmSync(base, { recursive: true, force: true }))

describe('gitIgnoredNames', () => {
  it('marca lo que dice .gitignore, también en subcarpetas', async () => {
    const repo = join(base, 'repo')
    mkdirSync(join(repo, 'src'), { recursive: true })
    execFileSync('git', ['init', '-q'], { cwd: repo })
    writeFileSync(join(repo, '.gitignore'), 'node_modules/\n*.log\n')
    mkdirSync(join(repo, 'node_modules'))
    writeFileSync(join(repo, 'a.log'), 'x')
    writeFileSync(join(repo, 'a.ts'), 'x')
    writeFileSync(join(repo, 'src', 'b.log'), 'x')
    writeFileSync(join(repo, 'src', 'b.ts'), 'x')
    const raiz = await gitIgnoredNames(runCommand, repo, '', ['node_modules', 'a.log', 'a.ts', 'src'])
    expect([...raiz].sort()).toEqual(['a.log', 'node_modules'])
    const sub = await gitIgnoredNames(runCommand, repo, 'src', ['b.log', 'b.ts'])
    expect([...sub]).toEqual(['b.log'])
  })

  it('fuera de un repositorio devuelve un conjunto vacío', async () => {
    const suelto = join(base, 'suelto')
    mkdirSync(suelto)
    writeFileSync(join(suelto, 'a.log'), 'x')
    expect((await gitIgnoredNames(runCommand, suelto, '', ['a.log'])).size).toBe(0)
  })
})

describe('escritura concurrente', () => {
  it('detecta que otro escritor modificó el archivo entre read y write', async () => {
    const dir = join(base, 'conc')
    mkdirSync(dir)
    writeFileSync(join(dir, 'f.txt'), 'original')
    const svc = new FileService({
      roots: { isAllowed: async () => true } as unknown as RootRegistry,
      gitIgnored: async () => new Set()
    })
    const leido = await svc.read(dir, 'f.txt')
    if (leido.status !== 'ok') throw new Error('debía leer')
    writeFileSync(join(dir, 'f.txt'), 'cambio de Claude')
    const r = await svc.write(dir, 'f.txt', 'mi edición', leido.hash)
    expect(r).toEqual({ status: 'conflict', diskHash: hashOf(Buffer.from('cambio de Claude')) })
  })
})
