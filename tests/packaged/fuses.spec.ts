import { test, expect } from '@playwright/test'
import { extractFile } from '@electron/asar'
import { FuseV1Options, FuseVersion, getCurrentFuseWire } from '@electron/fuses'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'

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
