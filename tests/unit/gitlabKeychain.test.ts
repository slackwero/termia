import { describe, expect, it, vi } from 'vitest'
import { OAUTH_ITEM, saveSecret, type KeychainItem } from '../../src/main/gitlab/keychain'

const TOKEN = 'renovar-prueba-1234567890abcdef'

describe('saveSecret valida el ítem antes de armar la línea de security -i', () => {
  it.each([
    ['servicio con espacio', { ...OAUTH_ITEM, service: 'termia:a b' }],
    ['cuenta con comillas', { ...OAUTH_ITEM, account: 'X" -w otro' }],
    ['etiqueta con comillas', { ...OAUTH_ITEM, label: 'TermIA" -w otro' }],
    ['etiqueta con salto de línea', { ...OAUTH_ITEM, label: 'TermIA\ndelete-generic-password' }],
    ['servicio vacío', { ...OAUTH_ITEM, service: '' }]
  ] as [string, KeychainItem][])('rechaza %s sin ejecutar nada', async (_nombre, item) => {
    const run = vi.fn()
    await expect(saveSecret(run as never, '/falso/security', item, TOKEN)).rejects.toThrow()
    expect(run).not.toHaveBeenCalled()
  })
})
