import { describe, expect, it } from 'vitest'
import { forgeKindFor, parseRemoteUrl } from '../../src/main/forge/remote'

describe('parseRemoteUrl', () => {
  it('lee los cuatro formatos y saca .git', () => {
    expect(parseRemoteUrl('git@github.com:a/b.git')).toEqual({ host: 'github.com', path: 'a/b' })
    expect(parseRemoteUrl('ssh://git@gitlab.example.com:2222/a/b/c.git')).toEqual({ host: 'gitlab.example.com', path: 'a/b/c' })
    expect(parseRemoteUrl('https://github.com/a/b.git')).toEqual({ host: 'github.com', path: 'a/b' })
    expect(parseRemoteUrl('https://user@gitlab.example.com/a/b')).toEqual({ host: 'gitlab.example.com', path: 'a/b' })
  })
  it('rechaza archivos, rutas locales y rutas peligrosas', () => {
    expect(parseRemoteUrl('file:///x')).toBeNull()
    expect(parseRemoteUrl('/srv/repos/x')).toBeNull()
    expect(parseRemoteUrl('../x/y')).toBeNull()
    expect(parseRemoteUrl('')).toBeNull()
    expect(parseRemoteUrl('https://github.com/-x/y')).toBeNull()
    expect(parseRemoteUrl('https://github.com/a/../b')).toBeNull()
    expect(parseRemoteUrl('https://github.com/solo')).toBeNull()
    expect(parseRemoteUrl('https://github.com/a/%E0%A4%A')).toBeNull()
  })
})

describe('forgeKindFor', () => {
  it('distingue GitHub, GitLab y el resto', () => {
    expect(forgeKindFor('github.com', [])).toBe('github')
    expect(forgeKindFor('gitlab.com', [])).toBe('gitlab')
    expect(forgeKindFor('gitlab.example.org', [])).toBeNull()
    expect(forgeKindFor('gitlab.example.org', ['GitLab.example.org'])).toBe('gitlab')
    expect(forgeKindFor('code.interno.com', ['code.interno.com'])).toBe('gitlab')
    expect(forgeKindFor('bitbucket.org', ['code.interno.com'])).toBeNull()
  })
})
