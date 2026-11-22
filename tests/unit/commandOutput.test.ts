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

describe('readCommandOutput con una salida enorme', () => {
  it('lee a lo sumo unas 400 líneas del búfer y devuelve las mismas últimas 200', () => {
    const lines = Array.from({ length: 10_000 }, (_, i) => ({ text: `l${i}` }))
    const inner = fakeBuffer(lines)
    let calls = 0
    const buf: BufferLike = {
      length: inner.length,
      getLine: (i) => {
        calls++
        return inner.getLine(i)
      }
    }
    const out = readCommandOutput(buf, 0, 9_999).split('\n')
    expect(calls).toBeLessThanOrEqual(410)
    expect(out).toHaveLength(200)
    expect(out[0]).toBe('l9800')
    expect(out[199]).toBe('l9999')
  })

  it('retrocede mientras la primera línea leída continúe a la anterior', () => {
    const lines: FakeLine[] = Array.from({ length: 1000 }, (_, i) => ({ text: `l${i}` }))
    lines[800] = { text: 'cola', wrapped: true }
    lines[799] = { text: 'cabeza ' }
    const out = readCommandOutput(fakeBuffer(lines), 0, 999, 200)
    expect(out).toContain('cabeza cola')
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
