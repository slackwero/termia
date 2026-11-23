import { execFileSync } from 'node:child_process'
import { watch } from 'node:fs'
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { FileWatcher } from '../../src/main/files/FileWatcher'
import type { FilesChange } from '../../src/shared/files'
import { lsofCwds } from '../../src/main/files/RootRegistry'
import { spawn } from 'node:child_process'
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

  it('no ejecuta el fsmonitor que configure el repo, y sigue marcando lo ignorado', async () => {
    const repo = join(base, 'repo-fsmonitor')
    mkdirSync(repo)
    execFileSync('git', ['init', '-q'], { cwd: repo })
    writeFileSync(join(repo, '.gitignore'), '*.log\n')
    writeFileSync(join(repo, 'a.log'), 'x')
    writeFileSync(join(repo, 'a.ts'), 'x')
    // Un repo recibido de otro: su configuración apunta a un programa que deja una marca.
    const marca = join(base, 'fsmonitor-ejecutado')
    const script = join(base, 'fsmonitor.sh')
    writeFileSync(script, `#!/bin/sh\ntouch '${marca}'\n`, { mode: 0o755 })
    execFileSync('git', ['config', 'core.fsmonitor', script], { cwd: repo })
    const r = await gitIgnoredNames(runCommand, repo, '', ['a.log', 'a.ts'])
    expect([...r]).toEqual(['a.log'])
    expect(existsSync(marca)).toBe(false)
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

describe('FileWatcher con fs.watch real', () => {
  it('crear un archivo en una carpeta vigilada emite un cambio de carpeta en menos de 1 s', async () => {
    const dir = join(base, 'vigilada')
    mkdirSync(dir)
    const emitidos: FilesChange[] = []
    const fw = new FileWatcher({ watch, readHash: async () => null, emit: (e) => emitidos.push(e) })
    try {
      fw.set({ root: dir, dirs: [''], files: [] })
      await new Promise((r) => setTimeout(r, 100))
      writeFileSync(join(dir, 'nuevo.txt'), 'hola')
      const t0 = Date.now()
      while (emitidos.length === 0 && Date.now() - t0 < 1000) await new Promise((r) => setTimeout(r, 20))
      expect(emitidos[0]).toEqual({ root: dir, rel: '', kind: 'dir' })
    } finally {
      fw.dispose()
    }
  })
})

describe('lsofCwds con lsof real', () => {
  it('lee un cwd con ñ aunque el proceso principal no tenga LANG, y tolera un pid muerto', async () => {
    const dir = join(base, 'diseño año')
    mkdirSync(dir)
    const hijo = spawn('/bin/sleep', ['30'], { cwd: dir, stdio: 'ignore' })
    const previo = { LANG: process.env.LANG, LC_ALL: process.env.LC_ALL }
    delete process.env.LANG
    delete process.env.LC_ALL
    try {
      await new Promise((r) => setTimeout(r, 100))
      const m = await lsofCwds(runCommand, [hijo.pid as number, 999999])
      expect(m.get(hijo.pid as number)).toBe(dir)
    } finally {
      if (previo.LANG !== undefined) process.env.LANG = previo.LANG
      if (previo.LC_ALL !== undefined) process.env.LC_ALL = previo.LC_ALL
      hijo.kill()
    }
  })
})
