import { spawn } from 'node:child_process'
import { describe, expect, it } from 'vitest'
import { spawnCaffeinate } from '../../src/main/system/CaffeinateManager'

describe('caffeinate propio', () => {
  it('con -w termina cuando termina el proceso vigilado', async () => {
    // Solo se toca el sleep y el caffeinate que esta prueba lanza.
    const sleeper = spawn('/bin/sleep', ['2'], { stdio: 'ignore' })
    const handle = spawnCaffeinate(sleeper.pid!)
    const started = Date.now()
    const exited = await new Promise<boolean>((resolve) => {
      handle.onExit(() => resolve(true))
      setTimeout(() => resolve(false), 5000)
    })
    handle.kill()
    sleeper.kill()
    expect(exited).toBe(true)
    expect(Date.now() - started).toBeLessThan(5000)
  }, 10_000)
})
