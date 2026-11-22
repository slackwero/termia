import { describe, expect, it } from 'vitest'
import {
  canExplain,
  canUnloadSecrets,
  consoleReducer,
  formatDuration,
  initialConsoleState,
  isBusy,
  routeClickAction,
  secretsLabel,
  type LoadedSecret
} from '../../src/renderer/src/state/consoleState'

const s0 = initialConsoleState('id', 'zsh')
const s1 = consoleReducer(s0, { type: 'promptStart' })
const s2 = consoleReducer(consoleReducer(s1, { type: 'commandLine', commandLine: 'sleep 2' }), {
  type: 'commandStart',
  at: 10
})
const s3 = consoleReducer(s2, { type: 'commandEnd', exitCode: 1, at: 1510 })

const git = {
  root: '/h/r',
  branch: 'main',
  commit: '1234567',
  upstream: 'origin/main',
  ahead: 0,
  behind: 0,
  staged: 0,
  unstaged: 0,
  untracked: 0,
  conflicts: 0,
  operation: null,
  step: null,
  partial: false
} as const

describe('consoleReducer', () => {
  it('commandEnd guarda el último comando con su duración', () => {
    expect(s3.lastCommand).toEqual({ commandLine: 'sleep 2', exitCode: 1, durationMs: 1500 })
  })
  it('el prompt no borra el último comando', () => {
    expect(consoleReducer(s3, { type: 'promptStart' }).lastCommand).toEqual(s3.lastCommand)
  })
  it('el evento git reemplaza el estado de git', () => {
    expect(consoleReducer(s1, { type: 'git', git }).git).toEqual(git)
    expect(consoleReducer(consoleReducer(s1, { type: 'git', git }), { type: 'git', git: null }).git).toBeNull()
  })
  it('un cwd dentro de la raíz conserva git y uno fuera lo borra', () => {
    const withGit = consoleReducer(consoleReducer(s1, { type: 'cwd', cwd: '/h/r' }), { type: 'git', git })
    expect(consoleReducer(withGit, { type: 'cwd', cwd: '/h/r/src' }).git).toEqual(git)
    expect(consoleReducer(withGit, { type: 'cwd', cwd: '/h/rx' }).git).toBeNull()
    expect(consoleReducer(withGit, { type: 'cwd', cwd: '/h' }).git).toBeNull()
  })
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

describe('secretos cargados', () => {
  const x: LoadedSecret = { variable: 'GITLAB_TOKEN', name: 'gitlab' }
  const y: LoadedSecret = { variable: 'NPM_TOKEN', name: 'npm' }

  it('una consola nueva no tiene secretos', () => {
    expect(s0.secrets).toEqual([])
  })
  it('la marca reemplaza la lista', () => {
    const conDos = consoleReducer(s1, { type: 'secrets', secrets: [x, y] })
    expect(conDos.secrets).toEqual([x, y])
    expect(consoleReducer(conDos, { type: 'secrets', secrets: [y] }).secrets).toEqual([y])
  })
  it('la misma lista no cambia el estado', () => {
    const conUno = consoleReducer(s1, { type: 'secrets', secrets: [x] })
    expect(consoleReducer(conUno, { type: 'secrets', secrets: [{ ...x }] })).toBe(conUno)
  })
  it('la consola que termina queda sin secretos y no revive', () => {
    const conUno = consoleReducer(s1, { type: 'secrets', secrets: [x] })
    const terminada = consoleReducer(conUno, { type: 'exited', exitCode: 0 })
    expect(terminada.secrets).toEqual([])
    expect(consoleReducer(terminada, { type: 'secrets', secrets: [x] }).secrets).toEqual([])
  })
  it('el texto de la llave nombra variable y secreto', () => {
    expect(secretsLabel([x, y])).toBe('Secretos cargados: GITLAB_TOKEN (gitlab), NPM_TOKEN (npm)')
  })
  it('solo se puede descargar en el prompt, sin nada escrito', () => {
    const enPrompt = consoleReducer(s1, { type: 'secrets', secrets: [x] })
    expect(canUnloadSecrets(enPrompt)).toBe(true)
    expect(canUnloadSecrets(consoleReducer(enPrompt, { type: 'userInput' }))).toBe(false)
    expect(canUnloadSecrets(consoleReducer(enPrompt, { type: 'commandStart', at: 1 }))).toBe(false)
    expect(canUnloadSecrets(s1)).toBe(false)
  })
})

describe('Claude Code en la consola', () => {
  const blocked = { state: 'blocked' as const, kind: 'permission' as const, id: 'a' }

  it('una consola nueva no tiene estado de Claude', () => {
    expect(s0.claude).toBeNull()
  })
  it('claudeStatus guarda el estado y claudeSeen lo marca visto', () => {
    const conDone = consoleReducer(s2, { type: 'claudeStatus', status: { state: 'done', msg: 'Listo' } })
    expect(conDone.claude).toEqual({ state: 'done', msg: 'Listo', seen: false })
    expect(consoleReducer(conDone, { type: 'claudeSeen' }).claude?.seen).toBe(true)
  })
  it('si claude sale sin avisar, el prompt de la shell limpia el estado', () => {
    const esperando = consoleReducer(s2, { type: 'claudeStatus', status: blocked })
    expect(consoleReducer(esperando, { type: 'promptStart' }).claude).toBeNull()
  })
  it('un clear de otra sesión no borra el estado', () => {
    const esperando = consoleReducer(s2, { type: 'claudeStatus', status: blocked })
    expect(consoleReducer(esperando, { type: 'claudeStatus', status: { state: 'clear', id: 'b' } }).claude).toEqual(esperando.claude)
  })
  it('la consola que termina queda sin estado y no revive', () => {
    const esperando = consoleReducer(s2, { type: 'claudeStatus', status: blocked })
    const terminada = consoleReducer(esperando, { type: 'exited', exitCode: 0 })
    expect(terminada.claude).toBeNull()
    expect(consoleReducer(terminada, { type: 'claudeStatus', status: blocked }).claude).toBeNull()
  })
})

describe('canExplain', () => {
  const ended = (code: number) => consoleReducer(s2, { type: 'commandEnd', exitCode: code, at: 20 })
  const atPrompt = (code: number) => consoleReducer(ended(code), { type: 'promptStart' })

  it('es verdadero en el prompt tras un comando que falló', () => {
    expect(canExplain(atPrompt(1))).toBe(true)
  })

  it('es falso con código 0 y con 130 (Ctrl-C)', () => {
    expect(canExplain(atPrompt(0))).toBe(false)
    expect(canExplain(atPrompt(130))).toBe(false)
  })

  it('es falso con un comando en curso y sin comando previo', () => {
    expect(canExplain(consoleReducer(atPrompt(1), { type: 'commandStart', at: 30 }))).toBe(false)
    expect(canExplain(s1)).toBe(false)
  })
})
