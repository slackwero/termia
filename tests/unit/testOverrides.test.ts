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
})
