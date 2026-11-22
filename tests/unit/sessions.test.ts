import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ClaudeSessions, encodeProjectDir, summarizeSessionLines } from '../../src/main/claude/sessions'

const j = (o: unknown): string => JSON.stringify(o)
const uuid = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`

describe('encodeProjectDir', () => {
  it('cambia todo lo que no es letra o número por «-»', () => {
    expect(encodeProjectDir('/Users/a/.claude/x_y')).toBe('-Users-a--claude-x-y')
  })
})

describe('summarizeSessionLines', () => {
  it('toma lo último de cada campo y ignora lo que no es JSON, incluida la última línea cortada', () => {
    const s = summarizeSessionLines([
      j({ type: 'ai-title', aiTitle: 'Primero' }),
      j({ type: 'user', cwd: '/a', gitBranch: 'x' }),
      'basura',
      j({ type: 'ai-title', aiTitle: 'Segundo' }),
      j({ type: 'last-prompt', lastPrompt: 'p1' }),
      j({ type: 'last-prompt', lastPrompt: 'p2' }),
      j({ type: 'assistant', cwd: '/b', gitBranch: 'y' }),
      '{"type":"user","cwd":"/c","gitBr'
    ])
    expect(s).toEqual({
      title: 'Segundo',
      lastPrompt: 'p2',
      cwd: '/b',
      branch: 'y'
    })
  })
})

describe('ClaudeSessions', () => {
  let dir: string
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'termia-sessions-'))
  })
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  function put(folder: string, name: string, lines: string[] | string, mtimeSec: number): void {
    mkdirSync(join(dir, folder), { recursive: true })
    const f = join(dir, folder, name)
    writeFileSync(f, typeof lines === 'string' ? lines : lines.join('\n') + '\n')
    utimesSync(f, mtimeSec, mtimeSec)
  }
  const session = (cwd: string, title: string | null, extra: string[] = []): string[] => [
    j({ type: 'user', cwd, gitBranch: 'main' }),
    ...(title ? [j({ type: 'ai-title', aiTitle: title })] : []),
    ...extra
  ]

  function fixtures(): void {
    put('-p-proj', `${uuid(1)}.jsonl`, session('/p/proj', 'Uno'), 1000)
    put('-p-proj', `${uuid(2)}.jsonl`, session('/p/proj', 'Dos'), 3000)
    put('-p-proj-sub', `${uuid(3)}.jsonl`, session('/p/proj/sub', 'Tres'), 2000)
    put('-p-projx', `${uuid(4)}.jsonl`, session('/p/projx', 'Ajena'), 4000)
    put('-p-proj-falso', `${uuid(5)}.jsonl`, session('/otro', 'Falsa'), 5000)
    put('-p-proj', 'notas.jsonl', session('/p/proj', 'No es uuid'), 6000)
    put('-p-proj', 'memory.txt', 'x', 6000)
    mkdirSync(join(dir, '-p-proj', 'memory'))
  }

  it('lista las del proyecto y sus subcarpetas, de la más reciente a la más antigua', async () => {
    fixtures()
    const r = await new ClaudeSessions({ projectsDir: dir }).list('/p/proj')
    expect(r.map((s) => s.id)).toEqual([uuid(2), uuid(3), uuid(1)])
    expect(r.map((s) => s.title)).toEqual(['Dos', 'Tres', 'Uno'])
    expect(r[0]).toMatchObject({
      cwd: '/p/proj',
      branch: 'main',
      updatedAt: 3000 * 1000
    })
  })

  it('el título cae al último pedido (limpio y cortado) y luego a «Sesión sin título»', async () => {
    const largo = 'a'.repeat(200)
    put(
      '-p',
      `${uuid(1)}.jsonl`,
      session('/p', null, [j({ type: 'last-prompt', lastPrompt: `\x1b[31mhola${largo}` })]),
      2000
    )
    put('-p', `${uuid(2)}.jsonl`, session('/p', null), 1000)
    const r = await new ClaudeSessions({ projectsDir: dir }).list('/p')
    expect(r[0]?.title).toBe('hola' + 'a'.repeat(116) + '…')
    expect(r[1]?.title).toBe('Sesión sin título')
  })

  it('encuentra un título que solo está al principio de un archivo de 1 MB', async () => {
    const filler = j({ type: 'assistant', cwd: '/p', text: 'z'.repeat(900) })
    const body = Array.from({ length: 1200 }, () => filler)
    put('-p', `${uuid(1)}.jsonl`, [j({ type: 'ai-title', aiTitle: 'Del principio' }), ...body], 1000)
    const r = await new ClaudeSessions({ projectsDir: dir }).list('/p')
    expect(r[0]?.title).toBe('Del principio')
  })

  it('una sesión con la última línea cortada se lista igual', async () => {
    put('-p', `${uuid(1)}.jsonl`, session('/p', 'Viva').join('\n') + '\n{"type":"user","cwd":"/p","gitBr', 1000)
    const r = await new ClaudeSessions({ projectsDir: dir }).list('/p')
    expect(r.map((s) => s.title)).toEqual(['Viva'])
  })

  it('la segunda llamada sin cambios no vuelve a leer, y un cambio sí', async () => {
    fixtures()
    const readSlice = vi.fn(async (file: string, start: number, length: number) =>
      (await readFile(file)).subarray(start, start + length).toString('utf8')
    )
    const s = new ClaudeSessions({ projectsDir: dir, readSlice })
    await s.list('/p/proj')
    const n = readSlice.mock.calls.length
    expect(n).toBeGreaterThan(0)
    await s.list('/p/proj')
    expect(readSlice.mock.calls.length).toBe(n)
    put('-p-proj', `${uuid(1)}.jsonl`, session('/p/proj', 'Uno cambiado'), 7000)
    const r = await s.list('/p/proj')
    expect(readSlice.mock.calls.length).toBeGreaterThan(n)
    expect(r[0]?.title).toBe('Uno cambiado')
  })

  it('devuelve como mucho 50 por proyecto y 100 en total', async () => {
    for (let i = 1; i <= 120; i++) put('-p', `${uuid(i)}.jsonl`, session('/p', `S${i}`), 1000 + i)
    const s = new ClaudeSessions({ projectsDir: dir })
    expect(await s.list('/p')).toHaveLength(50)
    const all = await s.list(null)
    expect(all).toHaveLength(100)
    expect(all[0]?.title).toBe('S120')
  })

  it('list(null) mezcla todas las carpetas', async () => {
    fixtures()
    const r = await new ClaudeSessions({ projectsDir: dir }).list(null)
    expect(r.map((s) => s.id)).toEqual([uuid(5), uuid(4), uuid(2), uuid(3), uuid(1)])
  })

  const big = (n = 400): string[] => Array.from({ length: n }, () => j({ type: 'progress', text: 'z'.repeat(900) }))

  it('una sesión sin cwd se lista en la carpeta exacta pero no en una de prefijo', async () => {
    put('-p-proj', `${uuid(1)}.jsonl`, [j({ type: 'ai-title', aiTitle: 'Sin cwd' })], 2000)
    put('-p-proj-sub', `${uuid(2)}.jsonl`, [j({ type: 'ai-title', aiTitle: 'Dudosa' })], 1000)
    const r = await new ClaudeSessions({ projectsDir: dir }).list('/p/proj')
    expect(r.map((x) => x.title)).toEqual(['Sin cwd'])
    expect(r[0]?.cwd).toBeNull()
  })

  it('lee el principio si el final solo tiene last-prompt y el ai-title está al inicio', async () => {
    const lines = [
      j({ type: 'ai-title', aiTitle: 'Título del inicio' }),
      j({ type: 'user', cwd: '/p' }),
      ...big(),
      j({ type: 'user', cwd: '/p' }),
      j({ type: 'last-prompt', lastPrompt: 'pedido' })
    ]
    put('-p', `${uuid(1)}.jsonl`, lines, 1000)
    const r = await new ClaudeSessions({ projectsDir: dir }).list('/p')
    expect(r[0]?.title).toBe('Título del inicio')
  })

  it('encuentra el cwd que solo está en el principio del archivo', async () => {
    put(
      '-p',
      `${uuid(1)}.jsonl`,
      [j({ type: 'user', cwd: '/p' }), ...big(), j({ type: 'ai-title', aiTitle: 'T' })],
      1000
    )
    put(
      '-p-x',
      `${uuid(2)}.jsonl`,
      [j({ type: 'user', cwd: '/otro' }), ...big(), j({ type: 'ai-title', aiTitle: 'U' })],
      900
    )
    const r = await new ClaudeSessions({ projectsDir: dir }).list('/p')
    expect(r.map((x) => x.cwd)).toEqual(['/p'])
  })

  it('una raíz con barra final coincide con su carpeta', async () => {
    put('-p-proj', `${uuid(1)}.jsonl`, session('/p/proj', 'Uno'), 1000)
    const r = await new ClaudeSessions({ projectsDir: dir }).list('/p/proj/')
    expect(r).toHaveLength(1)
  })

  it('el caché olvida los archivos que ya no aparecen', async () => {
    put('-p', `${uuid(1)}.jsonl`, session('/p', 'Uno'), 1000)
    const readSlice = vi.fn(async (file: string, start: number, length: number) =>
      (await readFile(file)).subarray(start, start + length).toString('utf8')
    )
    const s = new ClaudeSessions({ projectsDir: dir, readSlice })
    await s.list('/p')
    rmSync(join(dir, '-p', `${uuid(1)}.jsonl`))
    await s.list('/p')
    put('-p', `${uuid(1)}.jsonl`, session('/p', 'Uno'), 1000)
    const n = readSlice.mock.calls.length
    await s.list('/p')
    expect(readSlice.mock.calls.length).toBeGreaterThan(n)
  })

  it('si la carpeta de proyectos no existe devuelve []', async () => {
    expect(await new ClaudeSessions({ projectsDir: join(dir, 'no-existe') }).list(null)).toEqual([])
  })
})
