import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { encodeProjectDir } from '../../src/main/claude/sessions'
import {
  findConsoleSessions,
  lookupSessions,
  lookupSessionsSync,
  parsePsTable,
  parseSessionFile,
  type ProcEntry,
  type SessionFile
} from '../../src/main/restore/sessionFinder'

const uuid = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`

describe('parsePsTable', () => {
  it('lee pid y padre, e ignora lo que no son dos enteros', () => {
    expect(parsePsTable('  1     0\n 501   1\nbasura\n 7 x\n\n')).toEqual([
      { pid: 1, ppid: 0 },
      { pid: 501, ppid: 1 }
    ])
  })
})

describe('parseSessionFile', () => {
  const good = { pid: 4242, sessionId: uuid(1), cwd: '/p', kind: 'interactive', name: 'x' }
  it('un archivo de una sesión interactiva', () => {
    expect(parseSessionFile('4242.json', JSON.stringify(good))).toEqual({ pid: 4242, sessionId: uuid(1), cwd: '/p' })
  })
  it('null ante todo lo que no es una sesión interactiva bien formada', () => {
    const cases: [string, string][] = [
      ['4243.json', JSON.stringify(good)],
      ['4242.json', JSON.stringify({ ...good, kind: 'bg' })],
      ['4242.json', JSON.stringify({ ...good, sessionId: 'no-es-uuid' })],
      ['4242.json', JSON.stringify({ ...good, cwd: 'relativa' })],
      ['4242.json', '{"pid":4242,'],
      ['4242.json', JSON.stringify({ ...good, relleno: 'x'.repeat(70_000) })],
      ['abc.json', JSON.stringify(good)],
      ['4242.key', JSON.stringify(good)]
    ]
    for (const [name, text] of cases) expect(parseSessionFile(name, text)).toBeNull()
  })
})

describe('findConsoleSessions', () => {
  // c1 = shell 100, c2 = shell 200. 100→300 (claude), 300→400 (claude hijo),
  // 200→500 (npx), 500→600 (claude), 900→910 (claude de otra terminal).
  const shells = new Map([
    ['c1', 100],
    ['c2', 200]
  ])
  const procs: ProcEntry[] = [
    { pid: 100, ppid: 1 },
    { pid: 200, ppid: 1 },
    { pid: 300, ppid: 100 },
    { pid: 400, ppid: 300 },
    { pid: 500, ppid: 200 },
    { pid: 600, ppid: 500 },
    { pid: 900, ppid: 1 },
    { pid: 910, ppid: 900 }
  ]
  const file = (pid: number, n: number, cwd = '/p'): SessionFile => ({ pid, sessionId: uuid(n), cwd })
  const all = (): boolean => true

  it('cada consola se queda con el Claude que desciende de su shell, aunque sea indirecto', () => {
    const out = findConsoleSessions(shells, procs, [file(300, 3), file(600, 6, '/q')], all)
    expect(out.get('c1')).toEqual({ sessionId: uuid(3), cwd: '/p' })
    expect(out.get('c2')).toEqual({ sessionId: uuid(6), cwd: '/q' })
  })

  it('con dos candidatos gana el más cercano a la shell', () => {
    const out = findConsoleSessions(shells, procs, [file(400, 4), file(300, 3)], all)
    expect(out.get('c1')?.sessionId).toBe(uuid(3))
  })

  it('el más cercano sin transcripción cede al siguiente que la tiene', () => {
    const out = findConsoleSessions(shells, procs, [file(300, 3), file(400, 4)], (f) => f.pid === 400)
    expect(out.get('c1')?.sessionId).toBe(uuid(4))
  })

  it('sin candidatos con transcripción, la consola no tiene sesión', () => {
    const out = findConsoleSessions(shells, procs, [file(300, 3)], () => false)
    expect(out.has('c1')).toBe(false)
  })

  it('el Claude de otra terminal no le toca a ninguna consola', () => {
    expect(findConsoleSessions(shells, procs, [file(910, 9)], all).size).toBe(0)
  })

  it('dos consolas con Claude en la misma carpeta se quedan cada una con el suyo', () => {
    const out = findConsoleSessions(shells, procs, [file(300, 3, '/misma'), file(600, 6, '/misma')], all)
    expect(out.get('c1')?.sessionId).toBe(uuid(3))
    expect(out.get('c2')?.sessionId).toBe(uuid(6))
  })

  it('una cadena de padres con un ciclo termina sin colgarse', () => {
    const cyc: ProcEntry[] = [
      { pid: 5, ppid: 6 },
      { pid: 6, ppid: 5 }
    ]
    expect(findConsoleSessions(shells, cyc, [file(5, 5)], all).size).toBe(0)
  })
})

describe('lookupSessions y lookupSessionsSync', () => {
  function setup(): { sessionsDir: string; projectsDir: string; cwd: string } {
    const base = mkdtempSync(join(tmpdir(), 'termia-sesiones-'))
    const sessionsDir = join(base, 'sessions')
    const projectsDir = join(base, 'projects')
    const cwd = join(base, 'Mis cosas', 'año')
    mkdirSync(sessionsDir, { recursive: true })
    writeFileSync(join(sessionsDir, '300.json'), JSON.stringify({ pid: 300, sessionId: uuid(3), cwd, kind: 'interactive' }))
    writeFileSync(join(sessionsDir, '300.abc.key'), 'secreto')
    const dir = join(projectsDir, encodeProjectDir(cwd))
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, `${uuid(3)}.jsonl`), '{}\n')
    return { sessionsDir, projectsDir, cwd }
  }
  const shells = new Map([['c1', 100]])
  const table = '100 1\n300 100\n'

  it('la transcripción se busca con la carpeta codificada, también con espacios y eñes', async () => {
    const t = setup()
    const deps = { ...t, ps: async () => table, psSync: () => table }
    expect((await lookupSessions(shells, deps)).get('c1')).toEqual({ sessionId: uuid(3), cwd: t.cwd })
    expect(lookupSessionsSync(shells, deps).get('c1')).toEqual({ sessionId: uuid(3), cwd: t.cwd })
  })

  it('si ps falla, no hay sesiones', async () => {
    const t = setup()
    const deps = { ...t, ps: async () => null, psSync: () => null }
    expect((await lookupSessions(shells, deps)).size).toBe(0)
    expect(lookupSessionsSync(shells, deps).size).toBe(0)
  })

  it('sin carpeta de sesiones, no hay sesiones', async () => {
    const deps = { sessionsDir: '/no/existe', projectsDir: '/no/existe', ps: async () => table, psSync: () => table }
    expect((await lookupSessions(shells, deps)).size).toBe(0)
    expect(lookupSessionsSync(shells, deps).size).toBe(0)
  })
})
