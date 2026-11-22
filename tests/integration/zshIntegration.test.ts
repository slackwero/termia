import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { decodeOsc7, parseOsc633 } from '../../src/shared/osc'
import { quoteForCd } from '../../src/shared/shellQuote'
import { HOOKS_FILE, NONCE, makeFixtureHome, osc633Payloads, osc7Payloads, runShell } from './helpers'

const A = `\x1b]133;A;${NONCE}\x07`
const C = `\x1b]133;C;${NONCE}\x07`
const D = (code: number) => `\x1b]133;D;${code};${NONCE}\x07`
const commandLines = (out: string) =>
  osc633Payloads(out)
    .filter((p) => p.endsWith(`;${NONCE}`))
    .map((p) => parseOsc633(p.slice(0, -NONCE.length - 1)))

describe('integración de shell para zsh', () => {
  it('emite las marcas, con el nonce, y respeta la configuración del usuario', async () => {
    const home = makeFixtureHome()
    const dir = join(home, 'año con espacio')
    mkdirSync(dir)
    const out = await runShell(home, [
      `cd '${dir}'`,
      'false',
      'll',
      'echo "E=$FIXTURE_ENV P=$FIXTURE_PRECMD Z=${ZDOTDIR:-unset} T=$TERM_PROGRAM path=$path[-1] H=$HISTFILE"',
      'exit'
    ])
    expect(out).toContain(A)
    expect(out).toContain(C)
    expect(out).toContain(D(1))
    expect(commandLines(out)).toContainEqual({ kind: 'E', commandLine: 'false' })
    expect(osc7Payloads(out).map(decodeOsc7)).toContain(dir)
    expect(out).toContain('alias-ok')
    // /etc/zshrc no se lleva el historial a la carpeta de TermIA.
    expect(out).toContain(`E=1 P=1 Z=unset T=TermIA path=/opt/fixture/bin H=${home}/.zsh_history`)
    expect(out).toContain('fixture> ')
  })

  it('escapa ; y \\ en la línea de comando', async () => {
    const out = await runShell(makeFixtureHome(), ["echo 'a;b\\c'", 'exit'])
    expect(commandLines(out)).toContainEqual({ kind: 'E', commandLine: "echo 'a;b\\c'" })
  })

  it('no emite 133;D antes del primer comando', async () => {
    const out = await runShell(makeFixtureHome(), ['exit'])
    expect(out.indexOf('\x1b]133;D')).toBe(-1)
  })

  it('el nonce no llega a los programas que corren en la consola', async () => {
    const out = await runShell(makeFixtureHome(), ['echo "N=${TERMIA_NONCE:-ninguno} V=$(env | grep -c TERMIA_NONCE)"', 'exit'])
    expect(out).toContain('N=ninguno V=0')
  })

  // El entorno inicial del proceso lo lee cualquier programa del usuario con
  // `ps -E`: el nonce no debe estar ahí, solo la ruta de un archivo ya borrado.
  // `ps -E` muestra exactamente el entorno con que se lanzó la shell, que es el
  // que captura `onLaunch`.
  it('el nonce no está en el entorno con que arranca zsh y su archivo se borra al arrancar', async () => {
    let env: Record<string, string> = {}
    const out = await runShell(makeFixtureHome(), ['exit'], undefined, [], (e) => (env = e))
    expect(Object.values(env).filter((v) => v.includes(NONCE))).toEqual([])
    expect(Object.keys(env)).not.toContain('TERMIA_NONCE')
    const ruta = env.TERMIA_NONCE_FILE
    expect(ruta).toBeTruthy()
    expect(existsSync(ruta!)).toBe(false)
    expect(existsSync(dirname(ruta!))).toBe(false)
    // Las marcas siguen llevando el nonce, así que la shell sí lo recibió.
    expect(out).toContain(A)
  })

  it('con setopt allexport del usuario, el nonce tampoco llega a los programas', async () => {
    const home = makeFixtureHome({ '.zshrc': 'setopt allexport\n' })
    const out = await runShell(home, [`echo "V=$(env | grep -c ${NONCE})"`, 'exit'])
    expect(out).toContain('V=0')
  })

  it('funciona con setopt nounset en la configuración del usuario', async () => {
    const home = makeFixtureHome({ '.zshrc': "setopt nounset\nPS1='estricto> '\n" })
    const out = await runShell(home, ['false', 'echo "Z=${ZDOTDIR:-unset}"', 'exit'])
    expect(out).toContain(A)
    expect(out).toContain(D(1))
    expect(out).toContain('Z=unset')
    expect(out).not.toContain('parameter not set')
  })

  it('convive con un tema que reescribe PS1 desde un hook', async () => {
    const home = makeFixtureHome({
      '.zshrc': 'autoload -Uz add-zsh-hook\ntema() { PS1="tema-${#PWD}> " }\nadd-zsh-hook precmd tema\n'
    })
    const out = await runShell(home, ['false', 'true', 'exit'])
    expect(out).toContain('tema-')
    expect(out).toContain(D(1))
    expect(out).toContain(D(0))
  })

  it('respeta un ZDOTDIR propio del usuario y carga su .zlogin', async () => {
    const home = makeFixtureHome({
      '.zshenv': 'export ZDOTDIR="$HOME/.config/zsh"\n',
      '.config/zsh/.zshrc': "alias ll='echo alias-propio'\n",
      '.config/zsh/.zlogin': 'export LOGIN_OK=1\n'
    })
    const out = await runShell(home, ['ll', 'echo "L=${LOGIN_OK:-no} Z=$ZDOTDIR"', 'exit'])
    expect(out).toContain('alias-propio')
    expect(out).toContain(`L=1 Z=${home}/.config/zsh`)
    expect(out).toContain(A)
  })

  it('el cd que escribe Rutas llega bien con comilla, eñe y espacios', async () => {
    const home = makeFixtureHome()
    const dir = join(home, "año d'Ana con espacio")
    mkdirSync(dir)
    const out = await runShell(home, [quoteForCd(dir)!, 'exit'])
    expect(osc7Payloads(out).map(decodeOsc7)).toContain(dir)
  })
})

describe('__termia_escape', () => {
  const run = (script: string): string =>
    execFileSync('zsh', ['-f', '-c', `source '${HOOKS_FILE}'; ${script}`], { encoding: 'utf8' })

  it('escapa barra invertida, punto y coma y caracteres de control', () => {
    expect(run("__termia_escape $'a\\nb;c\\\\d\\te'; print -rn -- $REPLY")).toBe('a\\x0ab\\x3bc\\\\d\\x09e')
  })

  it('una línea de 60 KB con saltos de línea se escapa en menos de 1,5 s', () => {
    const start = Date.now()
    const out = run(
      "s=; for i in {1..2000}; do s+=\"linea $i con algo de texto;\"$'\\n'; done; __termia_escape \"$s\"; print -rn -- ${#REPLY}"
    )
    expect(Number(out)).toBeGreaterThan(60_000)
    expect(Date.now() - start).toBeLessThan(1500)
  })
})
