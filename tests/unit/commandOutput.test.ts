import { describe, expect, it } from 'vitest'
import {
  dropLastOutput,
  getLastOutput,
  readCommandOutput,
  setLastOutput,
  type BufferLike
} from '../../src/renderer/src/terminal/commandOutput'

interface FakeLine {
  text: string
  wrapped?: boolean
}

// Un búfer falso: la última bandera de `trim` se respeta como lo hace xterm.js.
function fakeBuffer(lines: FakeLine[]): BufferLike {
  return {
    length: lines.length,
    getLine: (i) => {
      const l = lines[i]
      if (!l) return undefined
      return { isWrapped: l.wrapped ?? false, translateToString: (trim) => (trim ? l.text.trimEnd() : l.text) }
    }
  }
}

describe('readCommandOutput', () => {
  it('une con la anterior las líneas cortadas por el ancho de la pantalla, sin salto', () => {
    const buf = fakeBuffer([{ text: 'uno' }, { text: 'abc ' }, { text: 'def', wrapped: true }, { text: 'tres' }])
    expect(readCommandOutput(buf, 0, 3)).toBe('uno\nabc def\ntres')
  })

  it('saca las líneas vacías del final', () => {
    const buf = fakeBuffer([{ text: 'a' }, { text: 'b' }, { text: '   ' }, { text: '' }])
    expect(readCommandOutput(buf, 0, 3)).toBe('a\nb')
  })

  it('se queda con las últimas maxLines líneas', () => {
    const buf = fakeBuffer(Array.from({ length: 10 }, (_, i) => ({ text: `l${i}` })))
    expect(readCommandOutput(buf, 0, 9, 3)).toBe('l7\nl8\nl9')
  })

  it('se queda con los últimos maxChars caracteres', () => {
    const buf = fakeBuffer([{ text: 'abcdefghij' }])
    expect(readCommandOutput(buf, 0, 0, 200, 4)).toBe('ghij')
  })

  it('lee solo el rango pedido y tolera uno fuera del búfer', () => {
    const buf = fakeBuffer([{ text: 'a' }, { text: 'b' }, { text: 'c' }])
    expect(readCommandOutput(buf, 1, 1)).toBe('b')
    expect(readCommandOutput(buf, 1, 99)).toBe('b\nc')
    expect(readCommandOutput(buf, 2, 0)).toBe('')
    expect(readCommandOutput(buf, -1, 1)).toBe('')
  })
})

describe('la última salida de cada consola', () => {
  it('se guarda, se lee y se descarta por consola', () => {
    expect(getLastOutput('x')).toBeNull()
    setLastOutput('x', 'hola')
    expect(getLastOutput('x')).toBe('hola')
    setLastOutput('x', null)
    expect(getLastOutput('x')).toBeNull()
    setLastOutput('y', 'otra')
    dropLastOutput('y')
    expect(getLastOutput('y')).toBeNull()
  })
})
