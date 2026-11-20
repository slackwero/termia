import { describe, expect, it } from 'vitest'
import { limitsFile, userDataDir } from '../../src/main/paths'

describe('userDataDir', () => {
  it('la app instalada usa TermIA', () => {
    expect(userDataDir({ isPackaged: true, appData: '/A', override: undefined })).toBe('/A/TermIA')
  })
  it('la de desarrollo usa su propia carpeta, para no pisar las favoritas de la instalada', () => {
    expect(userDataDir({ isPackaged: false, appData: '/A', override: undefined })).toBe('/A/TermIA-dev')
  })
  it('la variable de las pruebas manda', () => {
    expect(userDataDir({ isPackaged: false, appData: '/A', override: '/tmp/x' })).toBe('/tmp/x')
  })
})

describe('limitsFile', () => {
  it('desarrollo e instalada leen el mismo archivo que escribe la statusline', () => {
    expect(limitsFile({ appData: '/A', override: undefined })).toBe('/A/TermIA/claude-statusline.json')
  })
  it('en las pruebas vive en la carpeta temporal', () => {
    expect(limitsFile({ appData: '/A', override: '/tmp/x' })).toBe('/tmp/x/claude-statusline.json')
  })
})
