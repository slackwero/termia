import { describe, expect, it } from 'vitest'
import { redactSecrets } from '../../src/shared/redact'

describe('redactSecrets', () => {
  const casos: [string, string][] = [
    ['glpat-abcdefghijklmnopqrst', 'glpat-abcdefghijklmnopqrst'],
    ['ghp_' + 'a'.repeat(36), 'ghp_' + 'a'.repeat(36)],
    ['github_pat_11ABCDEFG0abcdefghij_klmnop', 'github_pat_11ABCDEFG0abcdefghij_klmnop'],
    ['sk-ant-api03-xxxx', 'sk-ant-api03-xxxx'],
    ['sk-' + 'b'.repeat(40), 'sk-' + 'b'.repeat(40)],
    ['AKIAIOSFODNN7EXAMPLE', 'AKIAIOSFODNN7EXAMPLE'],
    ['xoxb-123-456-abc', 'xoxb-123-456-abc']
  ]
  it.each(casos)('oculta %s', (_n, secreto) => {
    const out = redactSecrets(`error con ${secreto} al final`)
    expect(out).toBe('error con [oculto] al final')
  })

  it('oculta una clave privada completa', () => {
    const pem = '-----BEGIN OPENSSH PRIVATE KEY-----\nabc\ndef\n-----END OPENSSH PRIVATE KEY-----'
    expect(redactSecrets(`antes\n${pem}\ndespués`)).toBe('antes\n[oculto]\ndespués')
  })

  it('deja legible el contexto', () => {
    expect(redactSecrets('Authorization: Bearer abc.def')).toBe('Authorization: Bearer [oculto]')
    expect(redactSecrets('curl -H "x" token=abc123')).toBe('curl -H "x" token=[oculto]')
    expect(redactSecrets('password: hunter2')).toBe('password: [oculto]')
    expect(redactSecrets('SECRET="x y" ok')).toBe('SECRET=[oculto] ok')
  })

  it('no toca la palabra sin valor', () => {
    expect(redactSecrets('git commit -m "fix token parsing"')).toBe('git commit -m "fix token parsing"')
  })
})
