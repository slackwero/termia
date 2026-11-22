import type { ClaudeBlockKind, ClaudeRunState, ProgramStatus } from '../terminal/claudeStatus'

// Lo que TermIA sabe del Claude Code que corre en una consola, según su
// protocolo de estado (ver terminal/claudeStatus.ts). Todo aquí es puro: el store
// decide con estas funciones qué mostrar y cuándo avisar.

export interface ClaudeState {
  state: ClaudeRunState
  kind?: ClaudeBlockKind
  // El título de la sesión; Claude no lo manda siempre, así que se conserva.
  title?: string
  msg?: string
  // La sesión que informó el estado.
  id?: string
  // Para done y error: si el usuario ya lo vio.
  seen: boolean
}

export type ClaudeAlert = 'blocked' | 'done' | 'error'

function unseen(c: ClaudeState | null): boolean {
  return !!c && (c.state === 'done' || c.state === 'error') && !c.seen
}

export function nextClaude(prev: ClaudeState | null, s: ProgramStatus): ClaudeState | null {
  if (s.state === 'clear') {
    // Un clear de otra sesión no debe borrar el estado de la que sigue viva.
    if (prev && s.id !== undefined && prev.id !== undefined && s.id !== prev.id) return prev
    return null
  }
  // idle llega cuando un turno se interrumpe; no apaga lo que el usuario no vio.
  if (s.state === 'idle' && unseen(prev)) return prev
  const sameSession = !prev || s.id === undefined || prev.id === undefined || s.id === prev.id
  const keep = sameSession ? prev : null
  const next: ClaudeState = { state: s.state, seen: s.state !== 'done' && s.state !== 'error' }
  if (s.kind !== undefined) next.kind = s.kind
  const title = s.title ?? keep?.title
  if (title !== undefined) next.title = title
  if (s.msg !== undefined) next.msg = s.msg
  const id = s.id ?? keep?.id
  if (id !== undefined) next.id = id
  return next
}

// ¿Hay que avisar? Solo al pasar a blocked, done o error, y si el usuario no
// está mirando esa consola.
export function claudeAlert(prev: ClaudeState | null, next: ClaudeState | null, visible: boolean): ClaudeAlert | null {
  if (visible || !next) return null
  if (next.state !== 'blocked' && next.state !== 'done' && next.state !== 'error') return null
  if (prev?.state === next.state) return null
  return next.state
}

const KIND_LABEL: Record<ClaudeBlockKind, string> = {
  permission: 'permiso',
  question: 'una pregunta',
  auth: 'inicio de sesión'
}

const KIND_NOTICE: Record<ClaudeBlockKind, string> = {
  permission: 'Pide permiso',
  question: 'Te hace una pregunta',
  auth: 'Necesita que inicies sesión'
}

function withDetail(text: string, msg: string | undefined, sep = ': '): string {
  return msg ? `${text}${sep}${msg}` : text
}

// El punto de la pestaña y su texto. null: no se muestra nada.
export function claudeIndicator(
  c: ClaudeState | null
): { state: 'working' | 'blocked' | 'done' | 'error'; label: string } | null {
  if (!c) return null
  switch (c.state) {
    case 'working':
      return { state: 'working', label: withDetail('Claude está trabajando', c.msg) }
    case 'blocked': {
      const base = c.kind ? `Claude te necesita: ${KIND_LABEL[c.kind]}` : 'Claude te necesita'
      return { state: 'blocked', label: withDetail(base, c.msg, ' — ') }
    }
    case 'done':
      return c.seen ? null : { state: 'done', label: withDetail('Claude terminó', c.msg) }
    case 'error':
      return c.seen ? null : { state: 'error', label: withDetail('Claude tuvo un error', c.msg) }
    case 'idle':
      return null
  }
}

// El título y el cuerpo de la notificación de macOS. `place` es el proyecto o la carpeta.
export function claudeNotice(alert: ClaudeAlert, c: ClaudeState, place: string): { title: string; body: string } {
  switch (alert) {
    case 'blocked':
      return {
        title: `Claude te necesita · ${place}`,
        body: withDetail(c.kind ? KIND_NOTICE[c.kind] : 'Te necesita', c.msg)
      }
    case 'done':
      return { title: `Claude terminó · ${place}`, body: c.title ?? c.msg ?? '' }
    case 'error':
      return { title: `Claude tuvo un error · ${place}`, body: c.msg ?? '' }
  }
}

// ¿Esta consola espera al usuario? Es lo que cuenta el número del Dock.
export function needsAttention(c: ClaudeState | null): boolean {
  return !!c && (c.state === 'blocked' || unseen(c))
}
