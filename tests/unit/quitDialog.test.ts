import { describe, expect, it } from 'vitest'
import { quitMessage } from '../../src/main/quitDialog'

describe('quitMessage', () => {
  it('sin comandos en curso ni archivos sin guardar no pregunta nada', () => {
    expect(quitMessage(0, 0)).toBeNull()
  })

  it('solo comandos en curso: el aviso de siempre, con Salir y Cancelar', () => {
    expect(quitMessage(1, 0)).toEqual({ message: 'Hay 1 comando en curso.', detail: '¿Salir igual?', buttons: ['Salir', 'Cancelar'] })
    expect(quitMessage(3, 0)?.message).toBe('Hay 3 comandos en curso.')
  })

  it('solo archivos sin guardar: lo dice y el botón es Salir sin guardar', () => {
    expect(quitMessage(0, 1)).toEqual({
      message: '1 archivo sin guardar.',
      detail: 'Si sales, se pierden los cambios sin guardar.',
      buttons: ['Salir sin guardar', 'Cancelar']
    })
    expect(quitMessage(0, 4)?.message).toBe('4 archivos sin guardar.')
  })

  it('con ambos, van juntos, el detalle dice que se cortan los comandos y el botón es Salir sin guardar', () => {
    expect(quitMessage(2, 1)).toEqual({
      message: 'Hay 2 comandos en curso. 1 archivo sin guardar.',
      detail: 'Si sales, se cortan los comandos en curso y se pierden los cambios sin guardar.',
      buttons: ['Salir sin guardar', 'Cancelar']
    })
    expect(quitMessage(1, 2)?.message).toBe('Hay 1 comando en curso. 2 archivos sin guardar.')
  })
})
