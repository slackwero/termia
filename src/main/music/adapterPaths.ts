import { join } from 'node:path'

// Dónde está el adaptador del "Ahora suena": en la app instalada, en sus
// recursos (fuera del asar, porque perl lo carga como archivo normal); en
// desarrollo, en resources/mediaremote/, que compila npm run build.
export function mediaRemotePaths(o: { isPackaged: boolean; appPath: string; resourcesPath: string }): {
  script: string
  framework: string
  testClient: string
} {
  const dir = join(o.isPackaged ? o.resourcesPath : join(o.appPath, 'resources'), 'mediaremote')
  return {
    script: join(dir, 'mediaremote-adapter.pl'),
    framework: join(dir, 'MediaRemoteAdapter.framework'),
    testClient: join(dir, 'MediaRemoteAdapterTestClient')
  }
}
