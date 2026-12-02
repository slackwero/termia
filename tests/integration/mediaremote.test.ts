import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { runCommand } from '../../src/main/exec/run'
import { mediaRemotePaths } from '../../src/main/music/adapterPaths'

// El adaptador del "Ahora suena" de macOS, compilado por npm run build en
// resources/mediaremote/. Su comando `test` dice si puede leer el "Ahora suena".
describe('mediaremote-adapter', () => {
  it('el adaptador compilado pasa su propia prueba', async () => {
    const p = mediaRemotePaths({ isPackaged: false, appPath: resolve(__dirname, '../..'), resourcesPath: '' })
    const r = await runCommand('/usr/bin/perl', [p.script, p.framework, p.testClient, 'test'], { timeoutMs: 5000 })
    expect(r.error).toBeNull()
    expect(r.code).toBe(0)
  })
})
