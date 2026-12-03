import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { extractRefs, FIRST_READ_BYTES, subagentTranscripts, TranscriptTail } from '../../src/main/gitlab/transcriptRefs'

// Líneas inventadas con la forma de las conversaciones de Claude Code 2.1.333.
const T0 = Date.parse('2026-12-03T10:00:00.000Z')
const at = (min: number): string => new Date(T0 + min * 60_000).toISOString()

function toolLine(name: string, input: Record<string, unknown>, min = 0, extra: Record<string, unknown> = {}): string {
  return JSON.stringify({
    type: 'assistant',
    timestamp: at(min),
    sessionId: '00000000-0000-4000-8000-000000000000',
    message: { role: 'assistant', content: [{ type: 'text', text: 'hola' }, { type: 'tool_use', id: 'x', name, input }] },
    ...extra
  })
}

const OPTS = { since: T0 - 60_000, sessionCwd: '/u/centro', home: '/u' }

describe('extractRefs', () => {
  it('toma project_id numérico y rutas de las herramientas gitlab', () => {
    const r = extractRefs(
      [
        toolLine('mcp__gitlab__list_pipelines', { project_id: '123' }),
        toolLine('mcp__gitlab__get_pipeline', { project_id: 456 }),
        toolLine('mcp__GitLab-Sec__list_vulns', { project: 'grupo/api' }),
        toolLine('mcp__gitlab__get_project', { id: 'grupo/sub/otro' }),
        toolLine('mcp__gitlab__x', { fullPath: 'grupo/tres', full_path: 'grupo/cuatro', projectPath: 'grupo/cinco' })
      ],
      OPTS
    )
    expect([...r.projects.keys()].sort()).toEqual(['123', '456', 'grupo/api', 'grupo/cinco', 'grupo/cuatro', 'grupo/sub/otro', 'grupo/tres'])
  })

  it('no toma un id numérico', () => {
    const r = extractRefs([toolLine('mcp__gitlab__get_merge_request', { id: 43, merge_request_iid: 43 }), toolLine('mcp__gitlab__y', { id: '43' })], OPTS)
    expect(r.projects.size).toBe(0)
  })

  it('no toma argumentos de herramientas que no son de gitlab', () => {
    const r = extractRefs([toolLine('mcp__jira__get_issue', { project: 'grupo/api', project_id: '9' })], OPTS)
    expect(r.projects.size).toBe(0)
  })

  it('rechaza rutas con espacios o demasiado largas', () => {
    const r = extractRefs([toolLine('mcp__gitlab__x', { project: 'grupo/con espacio' }), toolLine('mcp__gitlab__x', { project: 'g/' + 'a'.repeat(300) })], OPTS)
    expect(r.projects.size).toBe(0)
  })

  it('toma file_path absolutos de Read y Edit', () => {
    const r = extractRefs(
      [
        toolLine('Read', { file_path: '/u/vecinos/api-pagos/app.py' }),
        toolLine('Edit', { file_path: '/u/vecinos/api-cambios/x.ts', old_string: 'a', new_string: 'b' }),
        toolLine('Write', { file_path: 'relativo.txt' })
      ],
      OPTS
    )
    expect([...r.paths.keys()].sort()).toEqual(['/u/vecinos/api-cambios/x.ts', '/u/vecinos/api-pagos/app.py'])
  })

  it('toma cd y git -C de Bash, relativos a la carpeta de la línea o de la sesión', () => {
    const r = extractRefs(
      [
        toolLine('Bash', { command: 'cd ../vecinos/api-pagos && git status' }),
        toolLine('Bash', { command: 'git -C "/u/vecinos/api-reportes" log -1; cd ~/proyectos/x' }),
        toolLine('Bash', { command: "cd 'con espacio/y'" }, 0, { cwd: '/u/otra' })
      ],
      OPTS
    )
    expect([...r.paths.keys()].sort()).toEqual(['/u/otra/con espacio/y', '/u/proyectos/x', '/u/vecinos/api-pagos', '/u/vecinos/api-reportes'])
  })

  it('ignora argumentos con $ o comodines', () => {
    const r = extractRefs([toolLine('Bash', { command: 'cd $HOME/x && cd /u/*/y && git -C "${D}" status && cd /u/a?b' })], OPTS)
    expect(r.paths.size).toBe(0)
  })

  it('respeta la ventana de tiempo', () => {
    const r = extractRefs([toolLine('mcp__gitlab__x', { project_id: '1' }, -5)], OPTS)
    expect(r.projects.size).toBe(0)
  })

  it('se queda con la hora más reciente de cada referencia', () => {
    const r = extractRefs([toolLine('mcp__gitlab__x', { project_id: '1' }, 5), toolLine('mcp__gitlab__x', { project_id: '1' }, 2)], OPTS)
    expect(r.projects.get('1')).toBe(T0 + 5 * 60_000)
  })

  it('salta líneas cortadas y que no son JSON', () => {
    const good = toolLine('mcp__gitlab__x', { project_id: '7' })
    const r = extractRefs(['no es json', good.slice(0, 40), '{"timestamp":"mal","message":{"content":[]}}', '{"message":null}', good], OPTS)
    expect([...r.projects.keys()]).toEqual(['7'])
  })
})

function fakeFile(initial: string) {
  let content = initial
  const reads: Array<{ start: number; length: number }> = []
  const tail = new TranscriptTail({
    size: async () => Buffer.byteLength(content),
    readSlice: async (_f, start, length) => {
      reads.push({ start, length })
      return Buffer.from(content).subarray(start, start + length)
    }
  })
  return {
    tail,
    reads,
    append: (s: string) => (content += s),
    set: (s: string) => (content = s)
  }
}

describe('TranscriptTail', () => {
  it('lee solo lo nuevo', async () => {
    const f = fakeFile('a\nb\n')
    expect(await f.tail.read('/t.jsonl')).toEqual(['a', 'b'])
    f.append('c\n')
    expect(await f.tail.read('/t.jsonl')).toEqual(['c'])
    expect(await f.tail.read('/t.jsonl')).toEqual([])
  })

  it('no devuelve la línea sin terminar', async () => {
    const f = fakeFile('a\nb')
    expect(await f.tail.read('/t.jsonl')).toEqual(['a'])
    f.append('c\n')
    expect(await f.tail.read('/t.jsonl')).toEqual(['bc'])
  })

  it('lee solo el final la primera vez, sin la primera línea cortada', async () => {
    let content = 'linea-vieja-larga\nentera\n' // 25 bytes: con 16, se empieza a mitad de la primera
    const reads: Array<{ start: number; length: number }> = []
    const tail = new TranscriptTail({
      firstReadBytes: 16,
      size: async () => Buffer.byteLength(content),
      readSlice: async (_f, start, length) => {
        reads.push({ start, length })
        return Buffer.from(content).subarray(start, start + length)
      }
    })
    expect(await tail.read('/grande.jsonl')).toEqual(['entera'])
    expect(reads[0]).toEqual({ start: 8, length: 17 })
    content += 'nueva\n'
    expect(await tail.read('/grande.jsonl')).toEqual(['nueva'])
    expect(reads[1]!.start).toBe(25)
  })

  it('si el final empieza justo en una línea, la conserva', async () => {
    const content = 'vieja-1\nvieja-2\nentera-1\nentera-2\n' // 34 bytes; 18 empieza en «entera-1»
    const tail = new TranscriptTail({
      firstReadBytes: 18,
      size: async () => Buffer.byteLength(content),
      readSlice: async (_f, start, length) => Buffer.from(content).subarray(start, start + length)
    })
    expect(await tail.read('/t.jsonl')).toEqual(['entera-1', 'entera-2'])
  })

  it('un carácter partido no corre el desplazamiento', async () => {
    let content = 'ñandú\n'
    const tail = new TranscriptTail({
      size: async () => Buffer.byteLength(content),
      readSlice: async (_f, start, length) => Buffer.from(content).subarray(start, start + length)
    })
    expect(await tail.read('/t.jsonl')).toEqual(['ñandú'])
    content += 'acción\n'
    expect(await tail.read('/t.jsonl')).toEqual(['acción'])
  })

  it('la primera lectura por omisión es de 16 MiB', () => {
    expect(FIRST_READ_BYTES).toBe(16 * 1024 * 1024)
  })

  it('empieza de nuevo si el archivo encoge', async () => {
    const f = fakeFile('a\nb\nc\n')
    await f.tail.read('/t.jsonl')
    f.set('x\n')
    expect(await f.tail.read('/t.jsonl')).toEqual(['x'])
  })

  it('forget olvida el desplazamiento', async () => {
    const f = fakeFile('a\n')
    await f.tail.read('/t.jsonl')
    f.tail.forget('/t.jsonl')
    expect(await f.tail.read('/t.jsonl')).toEqual(['a'])
  })

  it('un archivo que no se puede leer da una lista vacía', async () => {
    const tail = new TranscriptTail({
      size: async () => {
        throw new Error('ENOENT')
      }
    })
    expect(await tail.read('/no.jsonl')).toEqual([])
  })

  it('si se agregó más que el tope desde la última lectura, salta al final', async () => {
    let content = 'a\n'
    const reads: Array<{ start: number; length: number }> = []
    const tail = new TranscriptTail({
      firstReadBytes: 16,
      size: async () => Buffer.byteLength(content),
      readSlice: async (_f, start, length) => {
        reads.push({ start, length })
        return Buffer.from(content).subarray(start, start + length)
      }
    })
    await tail.read('/t.jsonl')
    content += 'x'.repeat(40) + '\nfinal\n' // 47 bytes nuevos: más que el tope de 16
    expect(await tail.read('/t.jsonl')).toEqual(['final'])
    expect(reads[1]!.length).toBeLessThanOrEqual(17)
  })
})


describe('subagentTranscripts', () => {
  it('da las conversaciones de los subagentes de una sesión que cambiaron desde `since`', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'termia-subagentes-'))
    try {
      const sid = '00000000-0000-4000-8000-000000000000'
      const main = join(dir, `${sid}.jsonl`)
      writeFileSync(main, '')
      const subs = join(dir, sid, 'subagents')
      mkdirSync(subs, { recursive: true })
      for (const f of ['agent-nuevo.jsonl', 'agent-viejo.jsonl', 'agent-nuevo.meta.json', 'otro.jsonl']) writeFileSync(join(subs, f), '')
      const old = new Date(T0 - 13 * 60 * 60_000)
      utimesSync(join(subs, 'agent-viejo.jsonl'), old, old)
      const now = new Date(T0)
      for (const f of ['agent-nuevo.jsonl', 'agent-nuevo.meta.json', 'otro.jsonl']) utimesSync(join(subs, f), now, now)
      expect(await subagentTranscripts(main, T0 - 12 * 60 * 60_000)).toEqual([join(subs, 'agent-nuevo.jsonl')])
      // Sin carpeta de subagentes, o con un archivo que no es de una sesión: nada.
      expect(await subagentTranscripts(join(dir, 'otra.jsonl'), 0)).toEqual([])
      expect(await subagentTranscripts(join(dir, 'nota.txt'), 0)).toEqual([])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
