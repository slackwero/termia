import { describe, expect, it, vi } from 'vitest'
import { buildExplainPrompt, buildJobExplainPrompt, ClaudeExplainer, CLAUDE_EXPLAIN_ARGS } from '../../src/main/claude/ClaudeExplainer'
import type { RunResult } from '../../src/main/exec/run'
import type { ToolEnv } from '../../src/main/exec/toolEnv'
import type { ExplainEvent, ExplainRequest, JobExplainRequest } from '../../src/shared/explain'

const req: ExplainRequest = {
  commandLine: 'npm test',
  exitCode: 1,
  cwd: '/tmp/p',
  output: 'boom'
}
const ok = (o: Partial<RunResult> = {}): RunResult => ({
  code: 0,
  stdout: 'Falló X',
  stderr: '',
  timedOut: false,
  canceled: false,
  error: null,
  ...o
})

function setup(
  opts: {
    which?: string | null
    claudeBin?: string
    run?: (...a: any[]) => Promise<RunResult>
  } = {}
) {
  const events: ExplainEvent[] = []
  const run = vi.fn(opts.run ?? (async () => ok()))
  const tools: ToolEnv = {
    env: async () => ({ PATH: '/x' }),
    which: async () => (opts.which === undefined ? '/bin/claude' : opts.which),
    resolve: async () => ({ error: 'no' })
  }
  let n = 0
  const ex = new ClaudeExplainer({
    run: run as never,
    tools,
    claudeBin: opts.claudeBin,
    workDir: '/work',
    emit: (e) => events.push(e),
    newId: () => `id${++n}`
  })
  return { ex, run, events }
}

describe('buildExplainPrompt', () => {
  it('incluye comando, código, carpeta y salida, y pide español en menos de 12 líneas', () => {
    const p = buildExplainPrompt(req)
    expect(p).toContain('npm test')
    expect(p).toContain('Código de salida: 1\n')
    expect(p).toContain('/tmp/p')
    expect(p).toContain('boom')
    expect(p).toContain('en español, en texto plano, en menos de 12 líneas')
  })
  it('oculta secretos en la línea de comando y en la salida', () => {
    const p = buildExplainPrompt({
      ...req,
      commandLine: 'curl token=abc123',
      output: 'glpat-abcdefghijklmnopqrst'
    })
    expect(p).not.toContain('abc123')
    expect(p).not.toContain('glpat-abcdefghijklmnopqrst')
    expect(p).toContain('[oculto]')
  })
  it('limpia controles y se queda con las últimas 12 000 letras de una salida enorme', () => {
    const output = '\x1b[31m' + 'a\x00'.repeat(20000) + 'b'.repeat(30000) + 'FINAL'
    const p = buildExplainPrompt({ ...req, output })
    // eslint-disable-next-line no-control-regex
    expect(/[\x00-\x08\x0b-\x1f\x7f]/.test(p)).toBe(false)
    const salida = p.split('Salida (solo el final):\n')[1] ?? ''
    expect(Array.from(salida).length).toBeLessThanOrEqual(12000)
    expect(salida.endsWith('FINAL')).toBe(true)
  })
})

describe('ClaudeExplainer (redacción)', () => {
  it('no filtra el cuerpo de una clave PEM que empieza antes del corte', () => {
    const cuerpo = 'A1b2C3d4'.repeat(7)
    const pem = `-----BEGIN RSA PRIVATE KEY-----\n${(cuerpo + '\n').repeat(296)}-----END RSA PRIVATE KEY-----`
    const p = buildExplainPrompt({ ...req, output: 'x'.repeat(9000) + '\n' + pem + '\n' + 'y'.repeat(1000) })
    expect(p).not.toContain(cuerpo)
    expect(p).toContain('[oculto]')
  })

  it('oculta secretos en la carpeta y en el stderr', async () => {
    expect(buildExplainPrompt({ ...req, cwd: '/tmp/token=abc123' })).not.toContain('abc123')
    const { ex, events } = setup({ run: async () => ok({ code: 1, stderr: 'fallo token=abc123\n' }) })
    await ex.start(req)
    await vi.waitFor(() => expect(events).toHaveLength(1))
    expect(JSON.stringify(events[0])).not.toContain('abc123')
  })
})

describe('ClaudeExplainer', () => {
  it('corre claude con los argumentos exactos y emite done', async () => {
    const { ex, run, events } = setup()
    const id = await ex.start(req)
    await vi.waitFor(() => expect(events).toHaveLength(1))
    expect(events[0]).toEqual({ requestId: id, kind: 'done', text: 'Falló X' })
    const [file, args, opts] = run.mock.calls[0]!
    expect(file).toBe('/bin/claude')
    expect(args).toEqual([
      '-p',
      '--output-format',
      'text',
      '--no-session-persistence',
      '--tools',
      '',
      '--strict-mcp-config',
      '--setting-sources',
      'project'
    ])
    expect(args).toEqual([...CLAUDE_EXPLAIN_ARGS])
    expect(opts.cwd).toBe('/work')
    expect(opts.timeoutMs).toBe(120000)
    expect(opts.input).toBe(buildExplainPrompt(req))
  })
  it('usa claudeBin si existe', async () => {
    const { ex, run, events } = setup({
      claudeBin: '/fake/claude',
      which: null
    })
    await ex.start(req)
    await vi.waitFor(() => expect(events).toHaveLength(1))
    expect(run.mock.calls[0]![0]).toBe('/fake/claude')
  })
  it('emite error si no encuentra claude', async () => {
    const { ex, run, events } = setup({ which: null })
    await ex.start(req)
    await vi.waitFor(() => expect(events).toHaveLength(1))
    expect(events[0]).toMatchObject({
      kind: 'error',
      message: 'No encontré «claude» en el PATH'
    })
    expect(run).not.toHaveBeenCalled()
  })
  it('emite error al vencer el tiempo', async () => {
    const { ex, events } = setup({
      run: async () => ok({ code: null, timedOut: true })
    })
    await ex.start(req)
    await vi.waitFor(() => expect(events).toHaveLength(1))
    expect(events[0]).toMatchObject({
      kind: 'error',
      message: 'Claude tardó más de 2 minutos'
    })
  })
  it('emite las primeras líneas de stderr si sale distinto de 0', async () => {
    const { ex, events } = setup({
      run: async () => ok({ code: 1, stderr: 'no hay sesión\notra\n' })
    })
    await ex.start(req)
    await vi.waitFor(() => expect(events).toHaveLength(1))
    expect(events[0]).toMatchObject({
      kind: 'error',
      message: 'no hay sesión\notra'
    })
  })

  const colgado =
    () =>
    async (_f: string, _a: string[], o: { signal: AbortSignal }): Promise<RunResult> =>
      new Promise((resolve) => o.signal.addEventListener('abort', () => resolve(ok({ code: null, canceled: true }))))

  it('un segundo start cancela el anterior sin que emita', async () => {
    let calls = 0
    const { ex, events } = setup({
      run: async (f: string, a: string[], o: { signal: AbortSignal }) =>
        ++calls === 1 ? colgado()(f, a, o) : ok({ stdout: 'segunda' })
    })
    await ex.start(req)
    await vi.waitFor(() => expect(calls).toBe(1))
    const id2 = await ex.start(req)
    await vi.waitFor(() => expect(events).toHaveLength(1))
    expect(events[0]).toEqual({
      requestId: id2,
      kind: 'done',
      text: 'segunda'
    })
  })
  it('cancel aborta y no emite', async () => {
    let signal: AbortSignal | undefined
    const { ex, events } = setup({
      run: async (f, a, o) => {
        signal = o.signal
        return colgado()(f, a, o)
      }
    })
    const id = await ex.start(req)
    await vi.waitFor(() => expect(signal).toBeDefined())
    ex.cancel(id)
    expect(signal!.aborted).toBe(true)
    await new Promise((r) => setTimeout(r, 20))
    expect(events).toHaveLength(0)
  })
  it('disposeAll aborta lo que esté en curso', async () => {
    let signal: AbortSignal | undefined
    const { ex, events } = setup({
      run: async (f, a, o) => {
        signal = o.signal
        return colgado()(f, a, o)
      }
    })
    await ex.start(req)
    await vi.waitFor(() => expect(signal).toBeDefined())
    ex.disposeAll()
    expect(signal!.aborted).toBe(true)
    await new Promise((r) => setTimeout(r, 20))
    expect(events).toHaveLength(0)
  })
})

describe('buildJobExplainPrompt', () => {
  const job: JobExplainRequest = { project: 'grupo/api-cambios', job: 'test-unit', stage: 'test', ref: 'intg', log: 'FAILED test_x\nexport TOKEN=glpat-abcdefghijklmnopqrst' }

  it('lleva proyecto, job, etapa y rama, y oculta secretos', () => {
    const p = buildJobExplainPrompt(job)
    expect(p.startsWith('Un job de CI de GitLab falló. Explícame qué falló y cómo arreglarlo, en español, en texto plano, en menos de 12 líneas.')).toBe(true)
    expect(p).toContain('Proyecto: grupo/api-cambios\n')
    expect(p).toContain('Job: test-unit\n')
    expect(p).toContain('Etapa: test\n')
    expect(p).toContain('Rama: intg\n')
    expect(p).toContain('FAILED test_x')
    expect(p).not.toContain('glpat-abcdefghijklmnopqrst')
  })

  it('se queda con las últimas 12 000 letras del log', () => {
    const p = buildJobExplainPrompt({ ...job, log: 'a'.repeat(30_000) + 'FINAL' })
    const log = p.split('Log (solo el final):\n')[1] ?? ''
    expect(log.length).toBe(12_000)
    expect(log.endsWith('FINAL')).toBe(true)
  })

  it('startJob corre claude con la pregunta del job', async () => {
    const { ex, run, events } = setup()
    const id = await ex.startJob(job)
    await vi.waitFor(() => expect(events).toHaveLength(1))
    expect(events[0]).toEqual({ requestId: id, kind: 'done', text: 'Falló X' })
    const input = (run.mock.calls[0]![2] as { input: string }).input
    expect(input).toContain('Job: test-unit')
    expect([...(run.mock.calls[0]![1] as string[])]).toEqual([...CLAUDE_EXPLAIN_ARGS])
  })
})
