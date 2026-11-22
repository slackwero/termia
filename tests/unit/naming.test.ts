import { describe, expect, it } from 'vitest'
import { composeTabName, projectNameFrom } from '../../src/shared/naming'

describe('projectNameFrom', () => {
  it('usa el nombre de la carpeta raíz', () => {
    expect(projectNameFrom('/Users/ana/proyectos/termia', '/Users/ana')).toBe('termia')
  })
  it('la carpeta personal es ~', () => {
    expect(projectNameFrom('/Users/ana', '/Users/ana')).toBe('~')
  })
  it('la raíz del disco es /', () => {
    expect(projectNameFrom('/', '/Users/ana')).toBe('/')
  })
})

describe('composeTabName', () => {
  const base = { project: 'termia', shellName: 'zsh', processName: null, manualName: null }

  it('en el prompt muestra la shell', () => {
    expect(composeTabName({ ...base, phase: 'prompt', commandLine: null }).full).toBe('termia · zsh')
  })
  it('mientras corre muestra el comando', () => {
    expect(composeTabName({ ...base, phase: 'running', commandLine: 'npm run dev' }).activity).toBe('npm run dev')
  })
  it('recorta comandos largos a 24 caracteres', () => {
    expect(composeTabName({ ...base, phase: 'running', commandLine: 'git log --oneline --graph --all' }).activity).toBe(
      'git log --oneline --grap…'
    )
  })
  it('sin integración usa el proceso en primer plano', () => {
    expect(composeTabName({ ...base, phase: 'unknown', commandLine: null, processName: 'vim' }).activity).toBe('vim')
  })
  it('el nombre manual manda', () => {
    expect(composeTabName({ ...base, phase: 'prompt', commandLine: null, manualName: 'servidor' }).full).toBe('servidor')
  })
  it('una shell que terminó lo dice', () => {
    expect(composeTabName({ ...base, phase: 'exited', commandLine: null }).full).toBe('termia · terminó')
  })
  it('sin proyecto muestra solo la actividad', () => {
    expect(composeTabName({ ...base, project: null, phase: 'prompt', commandLine: null }).full).toBe('zsh')
  })
})

describe('composeTabName con Claude Code', () => {
  const base = { project: 'termia', phase: 'running' as const, commandLine: 'claude', shellName: 'zsh', processName: 'claude', manualName: null }
  it('usa el título de la sesión de Claude como actividad', () => {
    expect(composeTabName({ ...base, claudeTitle: 'Secretos' }).full).toBe('termia · Secretos')
  })
  it('el nombre manual sigue mandando', () => {
    expect(composeTabName({ ...base, claudeTitle: 'Secretos', manualName: 'mía' }).full).toBe('mía')
  })
  it('un título en blanco no deja la pestaña vacía: usa el comando', () => {
    expect(composeTabName({ ...base, claudeTitle: '   ' }).full).toBe('termia · claude')
  })
  it('en el prompt no usa el título', () => {
    expect(composeTabName({ ...base, phase: 'prompt', claudeTitle: 'Secretos' }).activity).toBe('zsh')
  })
})
