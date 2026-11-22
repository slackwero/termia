import { describe, expect, it } from 'vitest'
import {
  claudeAlert,
  claudeIndicator,
  claudeNotice,
  needsAttention,
  nextClaude,
  type ClaudeState
} from '../../src/renderer/src/state/claude'

const working: ClaudeState = { state: 'working', seen: true, id: 'a', title: 'Secretos' }
const blocked: ClaudeState = { state: 'blocked', kind: 'permission', msg: 'Bash(npm test)', seen: true, id: 'a' }
const done: ClaudeState = { state: 'done', msg: 'Listo', seen: false, id: 'a', title: 'Secretos' }
const error: ClaudeState = { state: 'error', msg: 'Se cortó la red', seen: false }
const idle: ClaudeState = { state: 'idle', seen: true }

describe('nextClaude', () => {
  it('working → blocked → working → done', () => {
    const a = nextClaude(null, { state: 'working', title: 'Secretos', id: 'a' })
    expect(a).toEqual({ state: 'working', title: 'Secretos', id: 'a', seen: true })
    const b = nextClaude(a, { state: 'blocked', kind: 'permission', msg: 'Bash(npm test)' })
    expect(b).toEqual({ state: 'blocked', kind: 'permission', msg: 'Bash(npm test)', title: 'Secretos', id: 'a', seen: true })
    const c = nextClaude(b, { state: 'done', msg: 'Listo' })
    expect(c).toEqual({ state: 'done', msg: 'Listo', title: 'Secretos', id: 'a', seen: false })
  })
  it('error nace sin ver', () => {
    expect(nextClaude(working, { state: 'error', msg: 'x' })?.seen).toBe(false)
  })
  it('idle no apaga un done o un error sin ver', () => {
    expect(nextClaude(done, { state: 'idle' })).toBe(done)
    expect(nextClaude(error, { state: 'idle' })).toBe(error)
  })
  it('idle tras un done visto queda en idle', () => {
    expect(nextClaude({ ...done, seen: true }, { state: 'idle' })).toEqual({ state: 'idle', title: 'Secretos', id: 'a', seen: true })
  })
  it('clear sin id, o con el mismo id, borra el estado', () => {
    expect(nextClaude(blocked, { state: 'clear' })).toBeNull()
    expect(nextClaude(blocked, { state: 'clear', id: 'a' })).toBeNull()
  })
  it('clear con otro id no borra la sesión viva', () => {
    expect(nextClaude(blocked, { state: 'clear', id: 'b' })).toBe(blocked)
  })
  it('un estado con otro id reemplaza al anterior', () => {
    expect(nextClaude(blocked, { state: 'working', id: 'b' })).toEqual({ state: 'working', id: 'b', seen: true })
  })
})

describe('claudeAlert', () => {
  it('avisa al pasar a blocked, done o error, solo si no está a la vista', () => {
    expect(claudeAlert(working, blocked, false)).toBe('blocked')
    expect(claudeAlert(working, done, true)).toBeNull()
    expect(claudeAlert(working, done, false)).toBe('done')
    expect(claudeAlert(null, error, false)).toBe('error')
  })
  it('no repite un blocked que sigue blocked', () => {
    expect(claudeAlert(blocked, { ...blocked, kind: 'question', msg: 'otra cosa' }, false)).toBeNull()
  })
  it('no repite un done que sigue done, ni un error que sigue error', () => {
    expect(claudeAlert(done, { ...done, msg: 'Otra cosa' }, false)).toBeNull()
    expect(claudeAlert(done, done, false)).toBeNull()
    expect(claudeAlert(error, error, false)).toBeNull()
  })
  it('no avisa por idle, working ni clear', () => {
    expect(claudeAlert(done, idle, false)).toBeNull()
    expect(claudeAlert(blocked, working, false)).toBeNull()
    expect(claudeAlert(blocked, null, false)).toBeNull()
  })
})

describe('claudeIndicator', () => {
  it('muestra trabajando, te necesita, terminó y error con su texto', () => {
    expect(claudeIndicator({ state: 'working', seen: true })).toEqual({ state: 'working', label: 'Claude está trabajando' })
    expect(claudeIndicator({ state: 'working', msg: 'Leyendo', seen: true })?.label).toBe('Claude está trabajando: Leyendo')
    expect(claudeIndicator(blocked)?.label).toBe('Claude te necesita: permiso — Bash(npm test)')
    expect(claudeIndicator({ state: 'blocked', kind: 'question', seen: true })?.label).toBe('Claude te necesita: una pregunta')
    expect(claudeIndicator({ state: 'blocked', kind: 'auth', seen: true })?.label).toBe('Claude te necesita: inicio de sesión')
    expect(claudeIndicator(done)).toEqual({ state: 'done', label: 'Claude terminó: Listo' })
    expect(claudeIndicator({ state: 'done', seen: false })?.label).toBe('Claude terminó')
    expect(claudeIndicator(error)?.label).toBe('Claude tuvo un error: Se cortó la red')
  })
  it('no muestra nada para idle, para lo ya visto ni sin Claude', () => {
    expect(claudeIndicator(idle)).toBeNull()
    expect(claudeIndicator({ ...done, seen: true })).toBeNull()
    expect(claudeIndicator({ ...error, seen: true })).toBeNull()
    expect(claudeIndicator(null)).toBeNull()
  })
})

describe('claudeNotice', () => {
  it('arma el título y el cuerpo de cada aviso', () => {
    expect(claudeNotice('blocked', blocked, 'termia')).toEqual({
      title: 'Claude te necesita · termia',
      body: 'Pide permiso: Bash(npm test)'
    })
    expect(claudeNotice('blocked', { state: 'blocked', kind: 'question', seen: true }, 'x').body).toBe('Te hace una pregunta')
    expect(claudeNotice('blocked', { state: 'blocked', kind: 'auth', seen: true }, 'x').body).toBe('Necesita que inicies sesión')
    expect(claudeNotice('done', done, 'termia')).toEqual({ title: 'Claude terminó · termia', body: 'Secretos' })
    expect(claudeNotice('done', { state: 'done', msg: 'Listo', seen: false }, 'x').body).toBe('Listo')
    expect(claudeNotice('done', { state: 'done', seen: false }, 'x').body).toBe('')
    expect(claudeNotice('error', error, 'api')).toEqual({ title: 'Claude tuvo un error · api', body: 'Se cortó la red' })
  })
})

describe('needsAttention', () => {
  it('cuenta lo que espera al usuario', () => {
    expect(needsAttention(blocked)).toBe(true)
    expect(needsAttention(done)).toBe(true)
    expect(needsAttention(error)).toBe(true)
    expect(needsAttention({ ...done, seen: true })).toBe(false)
    expect(needsAttention(working)).toBe(false)
    expect(needsAttention(null)).toBe(false)
  })
})
