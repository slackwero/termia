import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { ClaudeLimitsWatcher } from '../../src/main/limits/ClaudeLimitsWatcher'
import type { LimitsSnapshot } from '../../src/shared/limits'

const watchers: ClaudeLimitsWatcher[] = []
afterEach(() => {
  for (const w of watchers.splice(0)) w.stop()
})

function setup(): { file: string; seen: LimitsSnapshot[]; watcher: ClaudeLimitsWatcher } {
  const file = join(mkdtempSync(join(tmpdir(), 'termia-limits-')), 'claude-statusline.json')
  const seen: LimitsSnapshot[] = []
  const watcher = new ClaudeLimitsWatcher(file, (s) => seen.push(s), 50)
  watchers.push(watcher)
  return { file, seen, watcher }
}

async function until(check: () => boolean, ms = 2000): Promise<void> {
  const start = Date.now()
  while (!check()) {
    if (Date.now() - start > ms) throw new Error('tiempo agotado')
    await new Promise((r) => setTimeout(r, 20))
  }
}

describe('ClaudeLimitsWatcher', () => {
  it('avisa cuando el archivo aparece después de empezar', async () => {
    const { file, seen, watcher } = setup()
    watcher.start()
    writeFileSync(file, JSON.stringify({ rate_limits: { five_hour: { used_percentage: 42 }, seven_day: { used_percentage: 18 } } }))
    await until(() => seen.some((s) => s.fiveHour === 42))
    expect(watcher.current()).toMatchObject({ fiveHour: 42, sevenDay: 18 })
  })

  it('un archivo de 2 MB no tiene dato y no lanza', async () => {
    const { file, seen, watcher } = setup()
    writeFileSync(file, 'x'.repeat(2_000_000))
    watcher.start()
    await new Promise((r) => setTimeout(r, 150))
    expect(watcher.current()).toMatchObject({ fiveHour: null, sevenDay: null })
    expect(seen.every((s) => s.fiveHour === null)).toBe(true)
  })

  it('sin archivo no hay dato', () => {
    const { watcher } = setup()
    watcher.start()
    expect(watcher.current()).toMatchObject({ fiveHour: null, sevenDay: null, updatedAt: null })
  })
})
