import { describe, expect, it } from 'vitest'
import { binaryStringToBytes, splitForPty } from '../../src/shared/ptyInput'

describe('splitForPty', () => {
  it('un texto corto va en un solo trozo', () => {
    expect(splitForPty('ls\r')).toEqual(['ls\r'])
  })
  it('un pegado de más de 1 MB se parte en trozos que caben en el IPC', () => {
    const big = 'x'.repeat(1_200_000)
    const chunks = splitForPty(big, 256_000)
    expect(chunks.every((c) => c.length <= 256_000)).toBe(true)
    expect(chunks.join('')).toBe(big)
  })
  it('nunca parte un par sustituto (emoji)', () => {
    const text = 'a'.repeat(9) + '🚀' + 'b'.repeat(5)
    const chunks = splitForPty(text, 10)
    expect(chunks.join('')).toBe(text)
    for (const c of chunks) expect(/[\uD800-\uDBFF]$/.test(c)).toBe(false)
  })
})

describe('binaryStringToBytes', () => {
  it('convierte cada carácter en su byte, sin pasar por UTF-8', () => {
    expect(Array.from(binaryStringToBytes('\x1b[M\xff\x80'))).toEqual([27, 91, 77, 255, 128])
  })
})
