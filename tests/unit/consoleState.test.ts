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

describe('texto escrito durante un comando', () => {
  it('cuenta para el prompt siguiente: zsh lo deja en la línea', () => {
    const typedAhead = consoleReducer(s2, { type: 'userInput' })
    const next = consoleReducer(typedAhead, { type: 'promptStart' })
    expect(next.typedSincePrompt).toBe(true)
    expect(routeClickAction(next, false)).toBe('new')
  })
  it('sin escribir durante el comando, el prompt siguiente queda limpio', () => {
    const next = consoleReducer(s3, { type: 'promptStart' })
    expect(routeClickAction(next, false)).toBe('cd')
  })
  it('el prompt de después vuelve a estar limpio', () => {
    const typedAhead = consoleReducer(consoleReducer(s2, { type: 'userInput' }), { type: 'promptStart' })
    const again = consoleReducer(consoleReducer(typedAhead, { type: 'commandStart', at: 20 }), { type: 'promptStart' })
    expect(again.typedSincePrompt).toBe(false)
  })
})

describe('shell que terminó con error', () => {
  it('queda marcada y no cuenta como ocupada', () => {
    const exited = consoleReducer(s2, { type: 'exited', exitCode: 3 })
    expect(exited).toMatchObject({ phase: 'exited', lastExitCode: 3 })
    expect(isBusy(exited)).toBe(false)
    expect(routeClickAction(exited, false)).toBe('new')
  })
  it('las marcas que xterm.js procese después no la reviven', () => {
    // El aviso de salida puede llegar antes de que xterm.js termine de procesar
    // la salida anterior, con las marcas del comando `exit`.
    let s = consoleReducer(s1, { type: 'exited', exitCode: 3 })
    s = consoleReducer(s, { type: 'commandLine', commandLine: 'exit 3' })
    s = consoleReducer(s, { type: 'commandStart', at: 99 })
    s = consoleReducer(s, { type: 'promptStart' })
    expect(s).toMatchObject({ phase: 'exited', commandLine: null, lastExitCode: 3 })
  })
  it('se puede renombrar aunque haya terminado', () => {
    const exited = consoleReducer(s1, { type: 'exited', exitCode: 3 })
    expect(consoleReducer(exited, { type: 'rename', name: 'roto' }).manualName).toBe('roto')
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
