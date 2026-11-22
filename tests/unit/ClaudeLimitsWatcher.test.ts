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

function setup(now?: () => number): { file: string; seen: LimitsSnapshot[]; watcher: ClaudeLimitsWatcher } {
  const file = join(mkdtempSync(join(tmpdir(), 'termia-limits-')), 'claude-statusline.json')
  const seen: LimitsSnapshot[] = []
  const watcher = new ClaudeLimitsWatcher(file, (s) => seen.push(s), 50, now)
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

  it('un archivo sin límites, de una sesión recién abierta, no borra los que había', async () => {
    const { file, seen, watcher } = setup()
    writeFileSync(file, JSON.stringify({ rate_limits: { five_hour: { used_percentage: 42 }, seven_day: { used_percentage: 18 } } }))
    watcher.start()
    await until(() => seen.some((s) => s.fiveHour === 42))
    writeFileSync(file, JSON.stringify({ model: { display_name: 'Opus' } }))
    await new Promise((r) => setTimeout(r, 200))
    expect(watcher.current()).toMatchObject({ fiveHour: 42, sevenDay: 18 })
  })

  it('pasada la hora de reinicio avisa 0 % sin esperar a que cambie el archivo', async () => {
    let now = Date.parse('2026-11-22T18:00:00.000Z')
    const { file, seen, watcher } = setup(() => now)
    const resetsAt = Date.parse('2026-11-22T19:00:00.000Z') / 1000
    writeFileSync(file, JSON.stringify({ rate_limits: { five_hour: { used_percentage: 42, resets_at: resetsAt } } }))
    watcher.start()
    await until(() => seen.some((s) => s.fiveHour === 42))
    now = Date.parse('2026-11-22T19:00:01.000Z')
    await until(() => watcher.current().fiveHour === 0)
    expect(watcher.current()).toMatchObject({ fiveHour: 0, fiveHourResetsAt: null })
  })

  it('sin archivo no hay dato', () => {
    const { watcher } = setup()
    watcher.start()
    expect(watcher.current()).toMatchObject({ fiveHour: null, sevenDay: null, updatedAt: null })
  })
})
