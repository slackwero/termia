import { describe, expect, it, vi } from 'vitest'
import { EMPTY_CONFIG, type ServiceConfig } from '../../src/main/config/localConfig'
import type { RunResult } from '../../src/main/exec/run'
import { ServicesManager } from '../../src/main/system/ServicesManager'
import { SystemService } from '../../src/main/system/SystemService'

const res = (o: Partial<RunResult> = {}): RunResult => ({ code: 0, stdout: '', stderr: '', timedOut: false, canceled: false, error: null, ...o })
const svc = (name: string): ServiceConfig => ({ name, status: ['est'], start: null, stop: null, detail: null })

describe('SystemService.snapshot', () => {
  it('con fresh relee config.json antes de devolver', async () => {
    let services: ServiceConfig[] = [svc('viejo')]
    const manager = new ServicesManager({
      run: vi.fn(async () => res()) as never,
      tools: { env: async () => ({}), which: async () => null, resolve: async (s) => ({ file: `/bin/${s[0]}`, args: s.slice(1) }) },
      loadConfig: async () => ({ config: { ...EMPTY_CONFIG, services }, error: null }),
      onChange: () => {}
    })
    const caffeinate = { isOn: () => false, holders: async () => [] }
    const system = new SystemService({ caffeinate: caffeinate as never, services: manager, dataDir: '/d', emit: () => {} })
    await manager.refresh()
    services = [svc('nuevo')]
    expect((await system.snapshot()).services.map((s) => s.name)).toEqual(['viejo'])
    expect((await system.snapshot({ fresh: true })).services.map((s) => s.name)).toEqual(['nuevo'])
  })
})
