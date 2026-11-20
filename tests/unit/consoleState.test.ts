import { describe, expect, it } from 'vitest'
import {
  consoleReducer,
  formatDuration,
  initialConsoleState,
  isBusy,
  routeClickAction
} from '../../src/renderer/src/state/consoleState'

const s0 = initialConsoleState('id', 'zsh')
const s1 = consoleReducer(s0, { type: 'promptStart' })
const s2 = consoleReducer(consoleReducer(s1, { type: 'commandLine', commandLine: 'sleep 2' }), {
  type: 'commandStart',
  at: 10
})
const s3 = consoleReducer(s2, { type: 'commandEnd', exitCode: 1 })

describe('consoleReducer', () => {
  it('arranca sin integración', () => {
    expect(s0.phase).toBe('unknown')
  })
  it('el prompt deja la fase en prompt y borra lo escrito', () => {
    expect(s1.phase).toBe('prompt')
    expect(s1.typedSincePrompt).toBe(false)
  })
  it('un comando en curso guarda su línea y su inicio', () => {
    expect(s2).toMatchObject({ phase: 'running', commandLine: 'sleep 2', commandStartedAt: 10 })
  })
  it('al terminar guarda el código y espera el siguiente prompt', () => {
    expect(s3).toMatchObject({ lastExitCode: 1, phase: 'running' })
    expect(consoleReducer(s3, { type: 'promptStart' })).toMatchObject({ phase: 'prompt', commandLine: null })
  })
  it('lo que escribe el usuario se registra', () => {
    expect(consoleReducer(s1, { type: 'userInput' }).typedSincePrompt).toBe(true)
  })
  it('escribir dos veces no cambia el estado', () => {
    const typed = consoleReducer(s1, { type: 'userInput' })
    expect(consoleReducer(typed, { type: 'userInput' })).toBe(typed)
  })
  it('un nombre vacío vuelve al automático', () => {
    expect(consoleReducer(s1, { type: 'rename', name: '  ' }).manualName).toBeNull()
    expect(consoleReducer(s1, { type: 'rename', name: ' servidor ' }).manualName).toBe('servidor')
  })
  it('el prompt olvida el proceso del comando anterior', () => {
    const withProcess = consoleReducer(s2, { type: 'process', name: 'sleep' })
    expect(consoleReducer(withProcess, { type: 'promptStart' }).processName).toBeNull()
  })
})

describe('routeClickAction', () => {
  it('en el prompt sin texto escrito hace cd', () => {
    expect(routeClickAction(s1, false)).toBe('cd')
  })
  it('no pisa lo que el usuario escribió', () => {
    expect(routeClickAction(consoleReducer(s1, { type: 'userInput' }), false)).toBe('new')
  })
  it('con un comando en curso abre otra consola', () => {
    expect(routeClickAction(s2, false)).toBe('new')
  })
  it('sin integración abre otra consola', () => {
    expect(routeClickAction(s0, false)).toBe('new')
  })
  it('con ⌘ abre siempre otra consola', () => {
    expect(routeClickAction(s1, true)).toBe('new')
  })
  it('sin consola activa abre otra', () => {
    expect(routeClickAction(null, false)).toBe('new')
  })
})

describe('isBusy', () => {
  it('una consola con un comando en curso está ocupada', () => {
    expect(isBusy(s2)).toBe(true)
    expect(isBusy(s1)).toBe(false)
  })
  it('sin integración, está ocupada si el proceso no es la shell', () => {
    expect(isBusy(consoleReducer(s0, { type: 'process', name: 'vim' }))).toBe(true)
    expect(isBusy(consoleReducer(s0, { type: 'process', name: 'zsh' }))).toBe(false)
  })
})

describe('formatDuration', () => {
  it('usa coma decimal', () => {
    expect(formatDuration(3200)).toBe('3,2 s')
    expect(formatDuration(45)).toBe('0,0 s')
  })
})
