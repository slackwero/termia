import { afterEach, describe, expect, it } from 'vitest'
import { runCommand } from '../../src/main/exec/run'
import { deleteSecret, OAUTH_ITEM, patItem, readSecret, saveSecret } from '../../src/main/gitlab/keychain'
import { makeTempKeychain, type TempKeychain } from '../support/keychain'

const SECURITY = '/usr/bin/security'

// Con un llavero descartable: nunca se toca el llavero de sesión.
describe('tokens de GitLab en el Llavero', () => {
  let keychain: TempKeychain | null = null
  afterEach(() => {
    keychain?.dispose()
    keychain = null
  })

  it('guarda por la entrada estándar, reemplaza, lee y borra sin pisar el otro ítem', async () => {
    keychain = makeTempKeychain([])
    const path = keychain.path
    const pat = patItem('gitlab')
    const read = (item: typeof pat) => readSecret(runCommand, SECURITY, item, undefined, path)

    expect(await read(OAUTH_ITEM)).toBeNull()
    await saveSecret(runCommand, SECURITY, OAUTH_ITEM, 'renovar-prueba-1234567890abcdef', path)
    await saveSecret(runCommand, SECURITY, pat, 'glpat-prueba-1234567890abcdef', path)
    expect(await read(OAUTH_ITEM)).toBe('renovar-prueba-1234567890abcdef')
    expect(await read(pat)).toBe('glpat-prueba-1234567890abcdef')

    await saveSecret(runCommand, SECURITY, OAUTH_ITEM, 'renovar-prueba-otro-0987654321', path)
    expect(await read(OAUTH_ITEM)).toBe('renovar-prueba-otro-0987654321')
    expect(await read(pat)).toBe('glpat-prueba-1234567890abcdef')

    await deleteSecret(runCommand, SECURITY, OAUTH_ITEM, path)
    expect(await read(OAUTH_ITEM)).toBeNull()
    expect(await read(pat)).toBe('glpat-prueba-1234567890abcdef')
    // Borrar lo que no existe no es un error.
    await deleteSecret(runCommand, SECURITY, OAUTH_ITEM, path)
  })
})
