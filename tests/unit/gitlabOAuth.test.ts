import { createHash } from 'node:crypto'
import { connect, createServer, type Server } from 'node:net'
import { describe, expect, it, vi } from 'vitest'
import { GitlabAuthError } from '../../src/main/gitlab/api'
import { authorizeUrl, exchangeCode, pkce, refreshTokens, revokeToken, waitForCallback } from '../../src/main/gitlab/oauth'

const ACCESS = 'acceso-prueba-0123456789abcdef'
const REFRESH = 'renovar-prueba-0123456789abcdef'
const REDIRECT = 'http://127.0.0.1:7181/callback'
const json = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status })

function freePort(): Promise<number> {
  return new Promise((ok) => {
    const s = createServer()
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address() as { port: number }
      s.close(() => ok(port))
    })
  })
}

function occupy(port: number): Promise<Server> {
  return new Promise((ok) => {
    const s = createServer()
    s.listen(port, '127.0.0.1', () => ok(s))
  })
}

describe('pkce y authorizeUrl', () => {
  it('el challenge es el SHA-256 del verificador en base64url', () => {
    const p = pkce()
    expect(p.verifier).toMatch(/^[A-Za-z0-9_-]{43}$/)
    expect(p.state).toMatch(/^[A-Za-z0-9_-]{22}$/)
    expect(p.challenge).toBe(createHash('sha256').update(p.verifier).digest('base64url'))
    expect(pkce().verifier).not.toBe(p.verifier)
  })

  it('arma la URL de autorización con PKCE y read_api', () => {
    const url = new URL(authorizeUrl({ base: 'https://gitlab.com', appId: 'app123', redirectUri: REDIRECT, state: 'st', challenge: 'ch' }))
    expect(url.origin + url.pathname).toBe('https://gitlab.com/oauth/authorize')
    expect(Object.fromEntries(url.searchParams)).toEqual({
      client_id: 'app123',
      redirect_uri: REDIRECT,
      response_type: 'code',
      state: 'st',
      scope: 'read_api',
      code_challenge: 'ch',
      code_challenge_method: 'S256'
    })
  })
})

describe('waitForCallback', () => {
  const opts = (port: number, extra: Partial<{ timeoutMs: number; signal: AbortSignal }> = {}) => ({
    port,
    state: 'bueno',
    timeoutMs: 5000,
    signal: new AbortController().signal,
    ...extra
  })

  it('ignora un state distinto y resuelve con el bueno; finish responde y cierra', async () => {
    const port = await freePort()
    const waiting = waitForCallback(opts(port))
    await new Promise((r) => setTimeout(r, 50))
    const wrong = await fetch(`http://127.0.0.1:${port}/callback?code=x&state=otro`)
    expect(wrong.status).toBe(400)
    const other = await fetch(`http://127.0.0.1:${port}/otra?code=x&state=bueno`)
    expect(other.status).toBe(404)
    const good = fetch(`http://127.0.0.1:${port}/callback?code=c0d1g0&state=bueno`)
    const r = await waiting
    expect(r.code).toBe('c0d1g0')
    r.finish(true)
    const res = await good
    expect(res.status).toBe(200)
    expect(await res.text()).toContain('TermIA')
    await expect(fetch(`http://127.0.0.1:${port}/callback`)).rejects.toThrow()
  })

  it('finish es idempotente: una segunda llamada no lanza ni cambia lo respondido', async () => {
    const port = await freePort()
    const waiting = waitForCallback(opts(port))
    await new Promise((r) => setTimeout(r, 50))
    const good = fetch(`http://127.0.0.1:${port}/callback?code=c0d1g0&state=bueno`)
    const r = await waiting
    r.finish(true)
    expect(() => r.finish(false)).not.toThrow()
    expect(await (await good).text()).toContain('quedó conectada')
  })

  it('una petición malformada se responde con 400 y no tumba nada', async () => {
    const port = await freePort()
    const waiting = waitForCallback(opts(port))
    await new Promise((r) => setTimeout(r, 50))
    for (const target of ['//[', 'http://[::1', '//evil.example/callback?state=bueno&code=x']) {
      const status = await new Promise<string>((ok) => {
        const sock = connect(port, '127.0.0.1', () => sock.write(`GET ${target} HTTP/1.1\r\nHost: x\r\n\r\n`))
        let raw = ''
        sock.on('data', (d) => (raw += d))
        sock.on('close', () => ok(raw.split('\r\n')[0] ?? ''))
        sock.on('error', () => ok('error'))
      })
      expect(status).toMatch(/ 400 /)
    }
    const good = fetch(`http://127.0.0.1:${port}/callback?code=c&state=bueno`)
    const r = await waiting
    r.finish(true)
    expect((await good).status).toBe(200)
  })

  it('si el usuario no autoriza, rechaza con un mensaje fijo', async () => {
    const port = await freePort()
    const waiting = waitForCallback(opts(port))
    const result = waiting.catch((e: Error) => e.message)
    await new Promise((r) => setTimeout(r, 50))
    await fetch(`http://127.0.0.1:${port}/callback?error=access_denied&state=bueno`)
    expect(await result).toBe('Cancelaste la autorización en GitLab')
  })

  it('vence el plazo, se puede cancelar y avisa si el puerto está ocupado', async () => {
    const p1 = await freePort()
    await expect(waitForCallback(opts(p1, { timeoutMs: 30 }))).rejects.toThrow('Nadie volvió de GitLab en 5 minutos')
    const p2 = await freePort()
    const ctrl = new AbortController()
    const waiting = waitForCallback(opts(p2, { signal: ctrl.signal }))
    ctrl.abort()
    await expect(waiting).rejects.toThrow('Se canceló la conexión')
    const p3 = await freePort()
    const busy = await occupy(p3)
    await expect(waitForCallback(opts(p3))).rejects.toThrow(`El puerto ${p3} está ocupado: cierra lo que lo usa y vuelve a intentar`)
    busy.close()
  })
})

describe('intercambio de tokens', () => {
  it('cambia el código por tokens con el verificador PKCE', async () => {
    const fetchFn = vi.fn(async (_u: string | URL | Request, _i?: RequestInit) =>
      json({ access_token: ACCESS, refresh_token: REFRESH, expires_in: 7200, token_type: 'Bearer' })
    )
    const t = await exchangeCode(fetchFn as never, { base: 'https://gitlab.com', appId: 'app123', code: 'c', verifier: 'v', redirectUri: REDIRECT })
    expect(t).toEqual({ accessToken: ACCESS, refreshToken: REFRESH, expiresIn: 7200 })
    const [url, init] = fetchFn.mock.calls[0]!
    expect(url).toBe('https://gitlab.com/oauth/token')
    expect(init?.method).toBe('POST')
    expect(init?.redirect).toBe('error')
    expect(Object.fromEntries(new URLSearchParams(String(init?.body)))).toEqual({
      client_id: 'app123',
      code: 'c',
      grant_type: 'authorization_code',
      redirect_uri: REDIRECT,
      code_verifier: 'v'
    })
  })

  it('renueva sin verificador y entiende la falta de expires_in', async () => {
    const fetchFn = vi.fn(async (_u: string | URL | Request, _i?: RequestInit) => json({ access_token: ACCESS, refresh_token: REFRESH }))
    const t = await refreshTokens(fetchFn as never, { base: 'https://gitlab.com', appId: 'app123', refreshToken: REFRESH, redirectUri: REDIRECT })
    expect(t.expiresIn).toBe(7200)
    expect(Object.fromEntries(new URLSearchParams(String(fetchFn.mock.calls[0]![1]?.body)))).toEqual({
      client_id: 'app123',
      refresh_token: REFRESH,
      grant_type: 'refresh_token',
      redirect_uri: REDIRECT
    })
  })

  it('400 es un rechazo y una respuesta sin tokens válidos no se acepta', async () => {
    const reject = vi.fn(async () => json({ error: 'invalid_grant' }, 400))
    await expect(
      refreshTokens(reject as never, { base: 'https://gitlab.com', appId: 'a', refreshToken: REFRESH, redirectUri: REDIRECT })
    ).rejects.toBeInstanceOf(GitlabAuthError)
    const weird = vi.fn(async () => json({ access_token: 'con espacio y "comillas" largas', refresh_token: REFRESH }))
    await expect(
      refreshTokens(weird as never, { base: 'https://gitlab.com', appId: 'a', refreshToken: REFRESH, redirectUri: REDIRECT })
    ).rejects.toThrow('GitLab devolvió una respuesta que no se entiende')
  })

  it('revokeToken nunca lanza', async () => {
    const down = vi.fn(async () => {
      throw new TypeError('fetch failed')
    })
    await expect(revokeToken(down as never, { base: 'https://gitlab.com', appId: 'a', token: REFRESH })).resolves.toBeUndefined()
    const fetchFn = vi.fn(async (_u: string | URL | Request, _i?: RequestInit) => new Response('{}'))
    await revokeToken(fetchFn as never, { base: 'https://gitlab.com', appId: 'a', token: REFRESH })
    expect(fetchFn.mock.calls[0]![0]).toBe('https://gitlab.com/oauth/revoke')
  })
})
