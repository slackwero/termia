import { describe, expect, it } from 'vitest'
import { parseCommandLine, parseMark, parseSecretsMark } from '../../src/renderer/src/terminal/marks'

const N = 'f00dcafe'

describe('parseMark (OSC 133)', () => {
  it('acepta las marcas con el nonce de la consola', () => {
    expect(parseMark(`A;${N}`, N)).toEqual({ type: 'promptStart' })
    expect(parseMark(`C;${N}`, N)).toEqual({ type: 'commandStart' })
    expect(parseMark(`D;1;${N}`, N)).toEqual({ type: 'commandEnd', exitCode: 1 })
  })
  it('rechaza las marcas sin nonce: las puede imprimir cualquier programa', () => {
    expect(parseMark('A', N)).toBeNull()
    expect(parseMark('D;0', N)).toBeNull()
  })
  it('rechaza un nonce equivocado', () => {
    expect(parseMark('A;otro', N)).toBeNull()
  })
  it('sin nonce de consola no acepta nada', () => {
    expect(parseMark('A;', '')).toBeNull()
  })
  it('un código de salida que no es número cuenta como 0', () => {
    expect(parseMark(`D;x;${N}`, N)).toEqual({ type: 'commandEnd', exitCode: 0 })
  })
})

describe('parseCommandLine (OSC 633;E)', () => {
  it('decodifica la línea con el nonce correcto', () => {
    expect(parseCommandLine(`E;echo a\\x3bb;${N}`, N)).toBe('echo a;b')
  })
  it('rechaza la línea sin nonce o con otro', () => {
    expect(parseCommandLine('E;rm -rf /', N)).toBeNull()
    expect(parseCommandLine('E;rm -rf /;otro', N)).toBeNull()
  })
})

describe('parseSecretsMark (OSC 633;S)', () => {
  it('lee la lista de secretos cargados', () => {
    expect(parseSecretsMark(`S;GITLAB_TOKEN=gitlab,NPM_TOKEN=npm;${N}`, N)).toEqual([
      { variable: 'GITLAB_TOKEN', name: 'gitlab' },
      { variable: 'NPM_TOKEN', name: 'npm' }
    ])
  })
  it('la lista vacía es válida', () => {
    expect(parseSecretsMark(`S;;${N}`, N)).toEqual([])
  })
  it('rechaza la marca sin nonce o con uno ajeno', () => {
    expect(parseSecretsMark('S;A=b', N)).toBeNull()
    expect(parseSecretsMark('S;A=b;otro', N)).toBeNull()
    expect(parseSecretsMark('S;;', '')).toBeNull()
  })
  it('rechaza la lista entera si una entrada es inválida', () => {
    expect(parseSecretsMark(`S;path=x;${N}`, N)).toBeNull()
    expect(parseSecretsMark(`S;A=-x;${N}`, N)).toBeNull()
    expect(parseSecretsMark(`S;A=b,sinigual;${N}`, N)).toBeNull()
    expect(parseSecretsMark(`S;A=<script>;${N}`, N)).toBeNull()
  })
  it('rechaza más de 32 entradas', () => {
    const lista = Array.from({ length: 33 }, (_, i) => `V${i}=n`).join(',')
    expect(parseSecretsMark(`S;${lista};${N}`, N)).toBeNull()
    const justas = Array.from({ length: 32 }, (_, i) => `V${i}=n`).join(',')
    expect(parseSecretsMark(`S;${justas};${N}`, N)).toHaveLength(32)
  })
  it('no confunde otras marcas 633', () => {
    expect(parseSecretsMark(`E;ls;${N}`, N)).toBeNull()
  })
})
