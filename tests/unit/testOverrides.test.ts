import { describe, expect, it } from 'vitest'
import { testOverrides } from '../../src/main/testOverrides'

describe('testOverrides', () => {
  it('ignora todo si no se permiten los ganchos de prueba', () => {
    expect(testOverrides({ TERMIA_CLAUDE_BIN: '/x' }, false)).toEqual({})
  })
  it('lee las variables si se permiten', () => {
    expect(testOverrides({ TERMIA_CLAUDE_BIN: '/x' }, true)).toEqual({ claudeBin: '/x' })
    expect(
      testOverrides({ TERMIA_SECURITY_BIN: '/s', TERMIA_GITLAB_BASE: 'http://127.0.0.1:1', TERMIA_GITLAB_CALLBACK_PORT: '7999' }, true)
    ).toEqual({ securityBin: '/s', gitlabBase: 'http://127.0.0.1:1', gitlabCallbackPort: 7999 })
    expect(testOverrides({ TERMIA_GITLAB_CALLBACK_PORT: 'x' }, true)).toEqual({})
  })
  it('lee el docker falso y las IPv4 de prueba', () => {
    expect(testOverrides({ TERMIA_DOCKER_BIN: '/d', TERMIA_LOCAL_ADDRESSES: '192.0.2.5, 192.0.2.6' }, true)).toEqual({
      dockerBin: '/d',
      localAddresses: ['192.0.2.5', '192.0.2.6']
    })
  })
  it('lee los programas falsos de la música y el pedido de usar las fuentes reales', () => {
    expect(testOverrides({ TERMIA_OSASCRIPT_BIN: '/o', TERMIA_MEDIAREMOTE_BIN: '/m', TERMIA_MUSIC_REAL: '1' }, true)).toEqual({
      osascriptBin: '/o',
      mediaRemoteBin: '/m',
      musicReal: true
    })
    expect(testOverrides({ TERMIA_MUSIC_REAL: 'si' }, true)).toEqual({})
    expect(testOverrides({ TERMIA_OSASCRIPT_BIN: '/o', TERMIA_MUSIC_REAL: '1' }, false)).toEqual({})
  })
})
