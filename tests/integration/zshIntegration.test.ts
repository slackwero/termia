import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { decodeOsc7, parseOsc633 } from '../../src/shared/osc'
import { makeFixtureHome, osc633Payloads, osc7Payloads, runShell } from './helpers'

describe('integración de shell para zsh', () => {
  it('emite las marcas y respeta la configuración del usuario', async () => {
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
    expect(out).toContain('\x1b]133;A\x07')
    expect(out).toContain('\x1b]133;C\x07')
    expect(out).toContain('\x1b]133;D;1\x07')
    expect(out).toContain('\x1b]633;E;false\x07')
    expect(osc7Payloads(out).map(decodeOsc7)).toContain(dir)
    expect(out).toContain('alias-ok')
    // /etc/zshrc no se lleva el historial a la carpeta de TermIA.
    expect(out).toContain(`E=1 P=1 Z=unset T=TermIA path=/opt/fixture/bin H=${home}/.zsh_history`)
    expect(out).toContain('fixture> ')
  })

  it('escapa ; y \\ en la línea de comando', async () => {
    const out = await runShell(makeFixtureHome(), ["echo 'a;b\\c'", 'exit'])
    expect(osc633Payloads(out).map(parseOsc633)).toContainEqual({ kind: 'E', commandLine: "echo 'a;b\\c'" })
  })

  it('no emite 133;D antes del primer comando', async () => {
    const out = await runShell(makeFixtureHome(), ['exit'])
    expect(out.indexOf('\x1b]133;D')).toBe(-1)
  })
})
