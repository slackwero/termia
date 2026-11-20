import { describe, expect, it } from 'vitest'
import { parseCommandLine, parseMark } from '../../src/renderer/src/terminal/marks'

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
