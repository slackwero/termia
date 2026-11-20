import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { isDirectory, resolveCwd } from '../../src/main/pty/cwd'

afterEach(() => vi.useRealTimers())

describe('resolveCwd', () => {
  it('una carpeta que existe se usa', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'termia-cwd-'))
    expect(await resolveCwd({ cwd: dir, home: '/Users/ana', isDirectory })).toBe(dir)
  })
  it('una carpeta que no existe vuelve a la personal', async () => {
    expect(await resolveCwd({ cwd: '/no/existe/termia', home: '/Users/ana', isDirectory })).toBe('/Users/ana')
  })
  it('sin carpeta pedida, la personal', async () => {
    expect(await resolveCwd({ cwd: undefined, home: '/Users/ana', isDirectory })).toBe('/Users/ana')
  })
  it('un disco de red que no responde no bloquea: al segundo, la personal', async () => {
    vi.useFakeTimers()
    const pending = resolveCwd({ cwd: '/Volumes/red', home: '/Users/ana', isDirectory: () => new Promise(() => {}) })
    await vi.advanceTimersByTimeAsync(1000)
    expect(await pending).toBe('/Users/ana')
  })
})
