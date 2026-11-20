import { describe, expect, it } from 'vitest'
import { deriveLang } from '../../src/shared/locale'

describe('deriveLang', () => {
  it('convierte un idioma con región', () => {
    expect(deriveLang('es-CL')).toBe('es_CL.UTF-8')
  })
  it('acepta el guion bajo', () => {
    expect(deriveLang('en_US')).toBe('en_US.UTF-8')
  })
  it('sin región usa el respaldo', () => {
    expect(deriveLang('es')).toBe('en_US.UTF-8')
  })
  it('una región numérica usa el respaldo', () => {
    expect(deriveLang('es-419')).toBe('en_US.UTF-8')
  })
  it('sin idioma usa el respaldo', () => {
    expect(deriveLang(undefined)).toBe('en_US.UTF-8')
  })
})
