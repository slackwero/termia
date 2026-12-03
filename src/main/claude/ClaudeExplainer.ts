import { randomUUID } from 'node:crypto'
import type { ExplainEvent, ExplainRequest, JobExplainRequest } from '../../shared/explain'
import { redactPemBlocks, redactSecrets } from '../../shared/redact'
import { cleanText } from '../../shared/sanitize'
import type { runCommand } from '../exec/run'
import type { ToolEnv } from '../exec/toolEnv'

// Sin herramientas, sin servidores MCP y sin sesión guardada: Claude solo lee
// lo que se le manda por la entrada estándar y responde.
export const CLAUDE_EXPLAIN_ARGS: readonly string[] = [
  '-p',
  '--output-format',
  'text',
  '--no-session-persistence',
  '--tools',
  '',
  '--strict-mcp-config',
  '--setting-sources',
  'project'
]

const MAX_OUTPUT_CHARS = 12_000
const MAX_REPLY_CHARS = 8000
const TIMEOUT_MS = 120_000

// Arma la pregunta: todo lo que viene de afuera se limpia y pasa por
// redactSecrets, y de la salida solo se conserva el final.
// El final de un texto de afuera, limpio y sin secretos. Las claves PEM se
// ocultan antes de recortar, para que el corte no deje su cuerpo sin marca. Luego
// se recorta con margen (para no partir un secreto en el borde), se redacta y se
// recorta otra vez: la redacción trabaja sobre un texto acotado.
function safeTail(text: string): string {
  const tail = Array.from(redactPemBlocks(cleanText(text, Number.MAX_SAFE_INTEGER)))
    .slice(-(MAX_OUTPUT_CHARS + 4000))
    .join('')
  return Array.from(redactSecrets(tail)).slice(-MAX_OUTPUT_CHARS).join('')
}

// Arma la pregunta: todo lo que viene de afuera se limpia y pasa por
// redactSecrets, y de la salida solo se conserva el final.
export function buildExplainPrompt(r: ExplainRequest): string {
  const commandLine = redactSecrets(cleanText(r.commandLine, 4000))
  const output = safeTail(r.output)
  return [
    'Un comando de mi terminal falló. Explícame qué falló y cómo arreglarlo, en español, en texto plano, en menos de 12 líneas.',
    '',
    `Comando: ${commandLine}`,
    `Código de salida: ${r.exitCode}`,
    `Carpeta: ${r.cwd === null ? 'desconocida' : redactSecrets(cleanText(r.cwd, 4000))}`,
    '',
    'Salida (solo el final):',
    output.length > 0 ? output : '(sin salida disponible)'
  ].join('\n')
}

// La misma pregunta para un job de CI de GitLab que falló.
export function buildJobExplainPrompt(r: JobExplainRequest): string {
  const field = (x: string): string => redactSecrets(cleanText(x, 300))
  const log = safeTail(r.log)
  return [
    'Un job de CI de GitLab falló. Explícame qué falló y cómo arreglarlo, en español, en texto plano, en menos de 12 líneas.',
    '',
    `Proyecto: ${field(r.project)}`,
    `Job: ${field(r.job)}`,
    `Etapa: ${field(r.stage)}`,
    `Rama: ${field(r.ref)}`,
    '',
    'Log (solo el final):',
    log.length > 0 ? log : '(sin log disponible)'
  ].join('\n')
}

export class ClaudeExplainer {
  private current: { id: string; abort: AbortController } | null = null

  constructor(
    private readonly d: {
      run: typeof runCommand
      tools: ToolEnv
      claudeBin?: string
      workDir: string
      emit: (e: ExplainEvent) => void
      newId?: () => string
    }
  ) {}

  // Devuelve el id de la petición y sigue en segundo plano: el resultado llega
  // por `emit`. Una petición nueva cancela la anterior, que no emite nada.
  async start(r: ExplainRequest): Promise<string> {
    return this.launch(buildExplainPrompt(r))
  }

  // Lo mismo para un job de CI que falló: comparte el turno con `start`.
  async startJob(r: JobExplainRequest): Promise<string> {
    return this.launch(buildJobExplainPrompt(r))
  }

  private launch(prompt: string): string {
    this.cancelCurrent()
    const id = (this.d.newId ?? randomUUID)()
    const abort = new AbortController()
    this.current = { id, abort }
    void this.execute(id, abort, prompt)
    return id
  }

  cancel(id: string): void {
    if (this.current?.id === id) this.cancelCurrent()
  }

  disposeAll(): void {
    this.cancelCurrent()
  }

  private cancelCurrent(): void {
    this.current?.abort.abort()
    this.current = null
  }

  private async execute(id: string, abort: AbortController, prompt: string): Promise<void> {
    const emitIfCurrent = (e: ExplainEvent): void => {
      if (abort.signal.aborted || this.current?.id !== id) return
      this.current = null
      this.d.emit(e)
    }
    try {
      const bin = this.d.claudeBin ?? (await this.d.tools.which('claude'))
      if (!bin) {
        emitIfCurrent({
          requestId: id,
          kind: 'error',
          message: 'No encontré «claude» en el PATH'
        })
        return
      }
      if (abort.signal.aborted) return
      const res = await this.d.run(bin, [...CLAUDE_EXPLAIN_ARGS], {
        cwd: this.d.workDir,
        env: await this.d.tools.env(),
        input: prompt,
        timeoutMs: TIMEOUT_MS,
        signal: abort.signal
      })
      if (res.canceled) return
      if (res.timedOut) {
        emitIfCurrent({
          requestId: id,
          kind: 'error',
          message: 'Claude tardó más de 2 minutos'
        })
      } else if (res.code === 0) {
        emitIfCurrent({
          requestId: id,
          kind: 'done',
          text: cleanText(res.stdout, MAX_REPLY_CHARS)
        })
      } else {
        const detail = redactSecrets(cleanText(res.stderr.split('\n').slice(0, 5).join('\n'), 600)).trim()
        const message = detail || res.error || `Claude terminó con el código ${res.code ?? 'desconocido'}`
        emitIfCurrent({ requestId: id, kind: 'error', message })
      }
    } catch (err) {
      emitIfCurrent({
        requestId: id,
        kind: 'error',
        message: cleanText(String(err), 300)
      })
    }
  }
}
