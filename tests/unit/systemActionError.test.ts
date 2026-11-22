import { describe, expect, it } from 'vitest'
import { actionErrorMessage } from '../../src/renderer/src/components/system/actionError'

describe('actionErrorMessage', () => {
  it('usa el mensaje del proceso principal sin el prefijo de Electron', () => {
    const err = new Error("Error invoking remote method 'system:service': Error: el servicio está ocupado")
    expect(actionErrorMessage(err)).toBe('el servicio está ocupado')
  })
  it('limpia caracteres de control', () => {
    expect(actionErrorMessage(new Error('mal\x1b[31m\x07 hecho'))).toBe('mal hecho')
  })
  it('sin mensaje útil cae al texto genérico', () => {
    expect(actionErrorMessage('x')).toBe('No pude completar la acción.')
    expect(actionErrorMessage(new Error('   '))).toBe('No pude completar la acción.')
  })
})
