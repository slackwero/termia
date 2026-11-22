import { describe, expect, it } from 'vitest'
import { testOverrides } from '../../src/main/testOverrides'

describe('testOverrides', () => {
  it('ignora todo si no se permiten los ganchos de prueba', () => {
    expect(testOverrides({ TERMIA_CLAUDE_BIN: '/x' }, false)).toEqual({})
  })
  it('lee las variables si se permiten', () => {
    expect(testOverrides({ TERMIA_CLAUDE_BIN: '/x' }, true)).toEqual({ claudeBin: '/x' })
    expect(
      testOverrides({ TERMIA_GH_BIN: '/g', TERMIA_SECURITY_BIN: '/s', TERMIA_GITLAB_API: 'http://127.0.0.1:1' }, true)
    ).toEqual({ ghBin: '/g', securityBin: '/s', gitlabApiBase: 'http://127.0.0.1:1' })
  })
  it('lee el docker falso y las IPv4 de prueba', () => {
    expect(testOverrides({ TERMIA_DOCKER_BIN: '/d', TERMIA_LOCAL_ADDRESSES: '192.0.2.5, 192.0.2.6' }, true)).toEqual({
      dockerBin: '/d',
      localAddresses: ['192.0.2.5', '192.0.2.6']
    })
  })
})
