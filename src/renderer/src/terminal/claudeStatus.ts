// El protocolo de estado de Claude Code (OSC 7501). No está documentado: el
// formato se leyó del ejecutable de Claude Code 2.1.330. Si Anthropic lo cambia,
// solo hay que tocar este archivo.
//
//   pregunta:  ESC ] 7501 ; ? BEL         (Claude pregunta si la terminal lo soporta)
//   respuesta: ESC ] 7501 ; ? BEL         (cualquier OSC 7501 que empiece con "?")
//   estado:    ESC ] 7501 ; state=<estado>:app=claude-code[:id=…][:kind=…]
//              [:progress=…][:title=<base64>][:msg=<base64>] BEL
//
// Cualquier programa de la consola puede imprimir esto, así que nada se toma tal
// cual: los textos se limpian y se cortan.

export type ClaudeRunState = 'working' | 'blocked' | 'done' | 'idle' | 'error'
export type ClaudeBlockKind = 'permission' | 'question' | 'auth'

export type ProgramStatus =
  | { state: ClaudeRunState; kind?: ClaudeBlockKind; title?: string; msg?: string; id?: string }
  | { state: 'clear'; id?: string }

export const PROBE_REPLY = '\x1b]7501;?\x07'

const RUN_STATES: readonly string[] = ['working', 'blocked', 'done', 'idle', 'error']
const BLOCK_KINDS: readonly string[] = ['permission', 'question', 'auth']
const ID = /^[A-Za-z0-9_.+-]{1,64}$/
const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/g
const MAX_TITLE = 120
const MAX_MSG = 300
// Claude corta el título a 192 bytes y el detalle a 2048: en base64, 256 y 2732
// caracteres. Lo que pase de esto no viene de Claude y no se decodifica, para que
// una secuencia enorme no congele la interfaz.
const MAX_RAW = { title: 280, msg: 2800 } as const
const MAX_DATA = 4096

// `data` es lo que va después de "7501;". Devuelve null si no es un estado de
// Claude Code bien formado.
export function parseProgramStatus(data: string): ProgramStatus | null {
  if (data.length > MAX_DATA) return null
  const fields = new Map<string, string>()
  for (const part of data.split(':')) {
    const eq = part.indexOf('=')
    if (eq <= 0) continue
    const key = part.slice(0, eq)
    if (!fields.has(key)) fields.set(key, part.slice(eq + 1))
  }
  const state = fields.get('state')
  const rawId = fields.get('id')
  const id = rawId !== undefined && ID.test(rawId) ? rawId : undefined

  if (state === 'clear') return id === undefined ? { state } : { state, id }
  if (state === undefined || !RUN_STATES.includes(state)) return null
  if (fields.get('app') !== 'claude-code') return null

  const status: { state: ClaudeRunState; kind?: ClaudeBlockKind; title?: string; msg?: string; id?: string } = {
    state: state as ClaudeRunState
  }
  const kind = fields.get('kind')
  if (kind !== undefined) {
    if (!BLOCK_KINDS.includes(kind)) return null
    status.kind = kind as ClaudeBlockKind
  }
  for (const [key, max] of [
    ['title', MAX_TITLE],
    ['msg', MAX_MSG]
  ] as const) {
    const raw = fields.get(key)
    if (raw === undefined) continue
    if (raw.length > MAX_RAW[key]) return null
    const text = decodeText(raw, max)
    if (text === null) return null
    if (text !== '') status[key] = text
  }
  if (id !== undefined) status.id = id
  return status
}

// base64 de UTF-8 → texto sin caracteres de control, cortado por caracteres.
function decodeText(raw: string, max: number): string | null {
  if (!BASE64.test(raw)) return null
  try {
    const binary = atob(raw)
    const bytes = Uint8Array.from(binary, (ch) => ch.charCodeAt(0))
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes).replace(CONTROL, '')
    return Array.from(text).slice(0, max).join('')
  } catch {
    return null
  }
}
