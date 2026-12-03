import { readFileSync, rmSync, statSync } from 'node:fs'
import { dirname } from 'node:path'
import { describe, expect, it } from 'vitest'
import { buildShellEnv, childBaseEnv, integrationDir } from '../../src/main/pty/shellEnv'

const o = {
  baseEnv: { PATH: '/usr/bin' } as NodeJS.ProcessEnv,
  shell: '/bin/zsh',
  integrationDir: '/app/shell/zsh',
  systemLocale: 'es-CL',
  home: '/Users/ana'
}

describe('buildShellEnv', () => {
  it('lanza la shell como shell de login con el entorno de TermIA', () => {
    const r = buildShellEnv(o)
    expect(r.file).toBe('/bin/zsh')
    expect(r.args).toEqual(['-l'])
    expect(r.env).toMatchObject({
      PATH: '/usr/bin',
      TERM: 'xterm-256color',
      COLORTERM: 'truecolor',
      TERM_PROGRAM: 'TermIA',
      LANG: 'es_CL.UTF-8',
      ZDOTDIR: '/app/shell/zsh',
      TERMIA_USER_ZDOTDIR: '/Users/ana'
    })
  })
  it('pasa el nonce de la consola por un archivo de un solo uso, no por el entorno', () => {
    const { env } = buildShellEnv({ ...o, nonce: 'abc123' })
    const file = env.TERMIA_NONCE_FILE
    expect(file).toBeTruthy()
    try {
      expect(readFileSync(file!, 'utf8')).toBe('abc123')
      expect(statSync(file!).mode & 0o777).toBe(0o600)
      expect(statSync(dirname(file!)).mode & 0o777).toBe(0o700)
      expect(env.TERMIA_NONCE).toBeUndefined()
      expect(Object.values(env).filter((v) => v.includes('abc123'))).toEqual([])
    } finally {
      rmSync(dirname(file!), { recursive: true, force: true })
    }
  })
  it('sin nonce no crea ningún archivo', () => {
    expect(buildShellEnv(o).env.TERMIA_NONCE_FILE).toBeUndefined()
  })
  it('si el idioma del sistema no está instalado, solo LC_CTYPE usa uno que sí, para que zsh mida bien las eñes', () => {
    const { env } = buildShellEnv({ ...o, localeExists: (n) => n === 'en_US.UTF-8' })
    expect(env.LANG).toBe('es_CL.UTF-8')
    expect(env.LC_CTYPE).toBe('en_US.UTF-8')
  })
  it('con el idioma del sistema instalado no agrega LC_CTYPE', () => {
    expect(buildShellEnv({ ...o, localeExists: () => true }).env.LC_CTYPE).toBeUndefined()
  })
  it('no toca LC_CTYPE si el entorno ya trae LANG, LC_CTYPE o LC_ALL', () => {
    const nunca = (): boolean => false
    expect(buildShellEnv({ ...o, baseEnv: { LANG: 'es_CL.UTF-8' }, localeExists: nunca }).env.LC_CTYPE).toBeUndefined()
    expect(buildShellEnv({ ...o, baseEnv: { LC_CTYPE: 'UTF-8' }, localeExists: nunca }).env.LC_CTYPE).toBe('UTF-8')
    expect(buildShellEnv({ ...o, baseEnv: { LC_ALL: 'C' }, localeExists: nunca }).env.LC_CTYPE).toBeUndefined()
  })
  it('le pasa a zsh la ruta del archivo que apaga las sugerencias en línea', () => {
    expect(buildShellEnv({ ...o, suggestionsOffFile: '/d/sugerencias-apagadas' }).env.TERMIA_SUGERENCIAS_APAGADAS).toBe(
      '/d/sugerencias-apagadas'
    )
    expect(buildShellEnv(o).env.TERMIA_SUGERENCIAS_APAGADAS).toBeUndefined()
    expect(
      buildShellEnv({ ...o, shell: '/bin/bash', suggestionsOffFile: '/d/sugerencias-apagadas' }).env.TERMIA_SUGERENCIAS_APAGADAS
    ).toBeUndefined()
  })
  it('no pisa un LANG existente', () => {
    expect(buildShellEnv({ ...o, baseEnv: { LANG: 'fr_FR.UTF-8' } }).env.LANG).toBe('fr_FR.UTF-8')
  })
  it('guarda el ZDOTDIR propio del usuario', () => {
    expect(buildShellEnv({ ...o, baseEnv: { ZDOTDIR: '/Users/ana/.config/zsh' } }).env.TERMIA_USER_ZDOTDIR).toBe(
      '/Users/ana/.config/zsh'
    )
  })
  it('fuera de zsh no instala la integración', () => {
    const env = buildShellEnv({ ...o, shell: '/bin/bash' }).env
    expect(env.ZDOTDIR).toBeUndefined()
    expect(env.TERMIA_USER_ZDOTDIR).toBeUndefined()
  })
  it('no copia variables sin valor', () => {
    expect('X' in buildShellEnv({ ...o, baseEnv: { X: undefined } }).env).toBe(false)
  })
})

describe('childBaseEnv', () => {
  it('no pasa a las consolas las variables internas de Electron ni de TermIA', () => {
    expect(
      childBaseEnv({
        PATH: '/bin',
        HOME: '/Users/ana',
        ELECTRON_RUN_AS_NODE: '1',
        ELECTRON_RENDERER_URL: 'http://localhost:5173',
        TERMIA_USER_DATA_DIR: '/tmp/x',
        TERMIA_RENDERER: 'dom'
      })
    ).toEqual({ PATH: '/bin', HOME: '/Users/ana' })
  })
  it('no pasa las marcas de una sesión de Claude Code que haya lanzado TermIA', () => {
    expect(
      childBaseEnv({
        PATH: '/bin',
        CLAUDECODE: '1',
        CLAUDE_CODE_CHILD_SESSION: '1',
        CLAUDE_CODE_SESSION_ID: 'abc',
        CLAUDE_CODE_MESSAGING_TOKEN: 'secreto',
        CLAUDE_PID: '123',
        CLAUDE_EFFORT: 'high'
      })
    ).toEqual({ PATH: '/bin' })
  })
})

describe('integrationDir', () => {
  it('empaquetada usa la carpeta de recursos', () => {
    expect(integrationDir({ isPackaged: true, appPath: '/a', resourcesPath: '/r' })).toBe('/r/shell/zsh')
  })
  it('en desarrollo usa la carpeta del repo', () => {
    expect(integrationDir({ isPackaged: false, appPath: '/a', resourcesPath: '/r' })).toBe('/a/resources/shell/zsh')
  })
})
