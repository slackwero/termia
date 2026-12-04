import { test, expect } from '@playwright/test'
import { extractFile } from '@electron/asar'
import { FuseV1Options, FuseVersion, getCurrentFuseWire } from '@electron/fuses'
import { spawnSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, relative, resolve } from 'node:path'
import { mediaRemotePaths } from '../../src/main/music/adapterPaths'

// Por defecto, la app de npm run dist. TERMIA_RELEASE_DIR permite revisar otra salida.
const APP = resolve(process.env.TERMIA_RELEASE_DIR ?? resolve(__dirname, '../../release'), 'mac-arm64/TermIA.app')

// Una terminal suele tener permisos de privacidad de macOS (por ejemplo, Acceso
// total al disco). Con estos fuses apagados, otro proceso no puede lanzar
// TermIA como un Node cualquiera ni inyectarle código para usar esos permisos.
test('la app instalable tiene apagados los fuses que permiten correr código ajeno', async () => {
  expect(existsSync(APP), 'falta release/mac-arm64/TermIA.app: correr npm run dist').toBe(true)
  const wire = await getCurrentFuseWire(APP)
  expect(wire.version).toBe(FuseVersion.V1)
  const on = (option: FuseV1Options): boolean => String(wire[option]) === '49' // '1' en ASCII
  expect(on(FuseV1Options.RunAsNode)).toBe(false)
  expect(on(FuseV1Options.EnableNodeOptionsEnvironmentVariable)).toBe(false)
  expect(on(FuseV1Options.EnableNodeCliInspectArguments)).toBe(false)
  expect(on(FuseV1Options.OnlyLoadAppFromAsar)).toBe(true)
  expect(on(FuseV1Options.EnableEmbeddedAsarIntegrityValidation)).toBe(true)
})

test('la app instalable no lee las variables de prueba', () => {
  const pkg = JSON.parse(
    extractFile(resolve(APP, 'Contents/Resources/app.asar'), 'package.json').toString('utf8')
  ) as Record<string, unknown>
  expect(pkg.productName).toBe('TermIA')
  expect(pkg.termiaTestBuild).toBeUndefined()
})

// El ícono de la app (Dock, Finder, ⌘Tab y notificaciones) es el de TermIA,
// no el de Electron: build/icon.icns, que electron-builder toma por omisión.
test('la app instalable usa el ícono de TermIA y no el de Electron', () => {
  const plist = readFileSync(resolve(APP, 'Contents/Info.plist'), 'utf8')
  const icon = /<key>CFBundleIconFile<\/key>\s*<string>([^<]+)<\/string>/.exec(plist)?.[1]
  expect(icon, 'Info.plist no declara CFBundleIconFile').toBeDefined()
  expect(icon).not.toBe('electron.icns')
  const bundled = readFileSync(resolve(APP, 'Contents/Resources', icon!))
  expect(bundled.equals(readFileSync(resolve(__dirname, '../../build/icon.icns')))).toBe(true)
})

// YouTube Music se lee por el "Ahora suena" de macOS con un adaptador que perl
// carga desde los recursos de la app. Su propio `test` dice si funciona.
test('la app instalable trae el adaptador del Ahora suena, que pasa su prueba, y explica el permiso de Spotify', () => {
  const p = mediaRemotePaths({ isPackaged: true, appPath: '', resourcesPath: resolve(APP, 'Contents/Resources') })
  for (const file of [p.script, p.framework, p.testClient]) expect(existsSync(file), `falta ${file}`).toBe(true)
  const r = spawnSync('/usr/bin/perl', [p.script, p.framework, p.testClient, 'test'], { timeout: 5000 })
  expect(r.status, String(r.stderr)).toBe(0)
  const plist = readFileSync(resolve(APP, 'Contents/Info.plist'), 'utf8')
  expect(plist).toContain('<key>NSAppleEventsUsageDescription</key>')
  expect(plist).toContain('TermIA muestra lo que suena en Spotify y lo controla desde la barra superior.')
})

// Los binarios que se compilan en la Mac (los de node-pty) guardaban en su
// información de depuración la ruta donde se armaron, con el usuario de macOS y
// la carpeta del proyecto. La app que se reparte no puede llevar esa ruta.
test('la app instalable no guarda rutas de la Mac donde se compiló', () => {
  const casa = homedir()
  const conRuta: string[] = []
  const recorrer = (dir: string): void => {
    // withFileTypes no sigue los enlaces simbólicos: cada archivo se lee una vez.
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const ruta = join(dir, entry.name)
      if (entry.isDirectory()) recorrer(ruta)
      else if (entry.isFile() && readFileSync(ruta).includes(casa)) conRuta.push(relative(APP, ruta))
    }
  }
  recorrer(APP)
  expect(conRuta).toEqual([])
})
