import { describe, expect, it } from 'vitest'
import { redactPemBlocks, redactSecrets } from '../../src/shared/redact'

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
    expect(redactSecrets('Authorization: Bearer abc.def')).toBe('Authorization: [oculto]')
    expect(redactSecrets('curl -H "x" token=abc123')).toBe('curl -H "x" token=[oculto]')
    expect(redactSecrets('password: hunter2')).toBe('password: [oculto]')
    expect(redactSecrets('SECRET="x y" ok')).toBe('SECRET=[oculto] ok')
  })

  it('no toca la palabra sin valor', () => {
    expect(redactSecrets('git commit -m "fix token parsing"')).toBe('git commit -m "fix token parsing"')
  })

  describe('formas reales de los mismos secretos', () => {
    const casos: [string, string][] = [
      ['{"access_token":"eyJabc.def.ghi"}', '{"access_token":"[oculto]"}'],
      ['{"password": "hunter2"}', '{"password": "[oculto]"}'],
      ['mysql --password hunter2 -u x', 'mysql --password [oculto] -u x'],
      ['run --token=abc123', 'run --token=[oculto]'],
      ['run --secret xyz', 'run --secret [oculto]'],
      ['git clone https://bob:pw123@host/r.git', 'git clone https://bob:[oculto]@host/r.git'],
      ['API_KEY=abcd1234', 'API_KEY=[oculto]'],
      ['apikey: x', 'apikey: [oculto]'],
      ['access_key=zzz', 'access_key=[oculto]'],
      ['client_secret=zzz', 'client_secret=[oculto]'],
      ['credential=zzz', 'credential=[oculto]'],
      ['private_key=zzz', 'private_key=[oculto]'],
      ['auth_token=zzz', 'auth_token=[oculto]'],
      ['GITLAB_TOKEN=zzz', 'GITLAB_TOKEN=[oculto]'],
      ['password: my long pass', 'password: [oculto]'],
      ['secret: otra frase larga\nsigue', 'secret: [oculto]\nsigue'],
      ['x eyJhbGciOiJI.eyJzdWIiOiIx.SflKxwRJSMeK y', 'x [oculto] y'],
      ['glptt-abcdefghijklmnop', '[oculto]'],
      ['gldt-abcdefghijklmnop', '[oculto]'],
      ['glrt-abcdefghijklmnop', '[oculto]'],
      ['glsoat-abcdefghijklmnop', '[oculto]'],
      ['glcbt-abcdefghijklmnop', '[oculto]'],
      ['xapp-1-A0B-123-abcdef', '[oculto]'],
      ['{"Authorization": "Basic abc"}', '{"Authorization": "[oculto]"}'],
      ['Authorization: Digest username="u", realm="r"', 'Authorization: [oculto]'],
      ['-----BEGIN PGP PRIVATE KEY BLOCK-----\nabc\n-----END PGP PRIVATE KEY BLOCK-----', '[oculto]']
    ]
    it.each(casos)('oculta %s', (entrada, esperado) => {
      expect(redactSecrets(entrada)).toBe(esperado)
    })
  })

  it('oculta un arreglo JSON completo', () => {
    expect(redactSecrets('{"token": ["a", "b"]}')).toBe('{"token": [oculto]}')
    expect(redactSecrets('{"token": ["a"]}')).toBe('{"token": [oculto]}')
  })

  it('es lineal con una cadena larga sin espacios', () => {
    const entrada = 'a.'.repeat(20000) + ' token=x'
    const t0 = performance.now()
    const out = redactSecrets(entrada)
    expect(performance.now() - t0).toBeLessThan(100)
    expect(out.endsWith('token=[oculto]')).toBe(true)
    const t1 = performance.now()
    redactSecrets('a.'.repeat(20000) + 'password: x')
    expect(performance.now() - t1).toBeLessThan(100)
  })

  it('oculta un arreglo JSON que ocupa varias líneas', () => {
    expect(redactSecrets('{"token": [\n "abc",\n "def"\n]}')).toBe('{"token": [oculto]}')
  })

  it('redactPemBlocks oculta una clave larga y sin cierre en menos de 100 ms', () => {
    const entrada = 'x\n-----BEGIN PRIVATE KEY-----\n' + 'A'.repeat(20000)
    const t0 = performance.now()
    const out = redactPemBlocks(entrada)
    expect(performance.now() - t0).toBeLessThan(100)
    expect(out).toBe('x\n[oculto]')
  })
})
