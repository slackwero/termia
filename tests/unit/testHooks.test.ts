import { describe, expect, it } from 'vitest'
import { testHooksAllowed } from '../../src/main/paths'

describe('testHooksAllowed', () => {
  it('en desarrollo, las variables de prueba valen', () => {
    expect(testHooksAllowed({ isPackaged: false, packageJson: {} })).toBe(true)
  })
  it('en la app instalada, no', () => {
    expect(testHooksAllowed({ isPackaged: true, packageJson: { name: 'termia' } })).toBe(false)
  })
  it('en la variante de prueba empaquetada, sí', () => {
    expect(testHooksAllowed({ isPackaged: true, packageJson: { termiaTestBuild: true } })).toBe(true)
  })
  it('un valor que no es exactamente true no cuenta', () => {
    expect(testHooksAllowed({ isPackaged: true, packageJson: { termiaTestBuild: 'true' } })).toBe(false)
  })
})
