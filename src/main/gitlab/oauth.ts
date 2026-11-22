import { createHash, randomBytes } from 'node:crypto'
import { createServer, type ServerResponse } from 'node:http'
import { GitlabApiError, GitlabAuthError } from './api'
import { isTokenFormat } from './keychain'

const FETCH_TIMEOUT_MS = 10_000
const DEFAULT_EXPIRES_S = 7200
const NOT_UNDERSTOOD = 'GitLab devolvió una respuesta que no se entiende'

export interface OAuthTokens {
  accessToken: string
  refreshToken: string
  expiresIn: number // segundos
}

// Verificador PKCE, su desafío (SHA-256 en base64url) y un `state` al azar.
export function pkce(): { verifier: string; challenge: string; state: string } {
  const verifier = randomBytes(32).toString('base64url')
  return {
    verifier,
    challenge: createHash('sha256').update(verifier).digest('base64url'),
    state: randomBytes(16).toString('base64url')
  }
}

export function authorizeUrl(o: { base: string; appId: string; redirectUri: string; state: string; challenge: string }): string {
  const params = new URLSearchParams({
    client_id: o.appId,
    redirect_uri: o.redirectUri,
    response_type: 'code',
    state: o.state,
    scope: 'read_api',
    code_challenge: o.challenge,
    code_challenge_method: 'S256'
  })
  return `${o.base}/oauth/authorize?${params.toString()}`
}

function page(ok: boolean): string {
  const text = ok
    ? 'TermIA quedó conectada a GitLab. Ya puedes cerrar esta pestaña.'
    : 'TermIA no pudo conectarse a GitLab. Vuelve a TermIA para ver qué pasó.'
  return `<!doctype html><meta charset="utf-8"><title>TermIA</title><body style="font-family:-apple-system,sans-serif;padding:40px"><p>${text}</p></body>`
}

function send(res: ServerResponse, status: number, body: string): void {
  // Sin conexiones persistentes: al cerrar el servidor no queda ninguna abierta.
  res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8', Connection: 'close' })
  res.end(body)
}

export interface Callback {
  code: string
  finish: (ok: boolean) => void // responde al navegador y cierra el servidor
}

// Espera la vuelta del navegador en 127.0.0.1:<puerto>/callback. Solo acepta el
// `state` de esta conexión; lo demás se responde con error y se sigue esperando.
export function waitForCallback(o: {
  port: number
  state: string
  timeoutMs: number
  signal: AbortSignal
  onListening?: () => void // el navegador se abre recién cuando el servidor escucha
}): Promise<Callback> {
  return new Promise((resolve, reject) => {
    let settled = false
    const server = createServer((req, res) => {
      // Cualquier proceso local puede llegar a este puerto: una ruta rara no debe
      // tumbar el proceso principal.
      const target = req.url ?? '/'
      if (!target.startsWith('/') || target.startsWith('//')) return send(res, 400, page(false))
      let url: URL
      try {
        url = new URL(target, 'http://127.0.0.1')
      } catch {
        return send(res, 400, page(false))
      }
      if (req.method !== 'GET' || url.pathname !== '/callback') return send(res, 404, page(false))
      if (settled || url.searchParams.get('state') !== o.state) return send(res, 400, page(false))
      const error = url.searchParams.get('error')
      if (error) {
        send(res, 200, page(false))
        return fail(error === 'access_denied' ? 'Cancelaste la autorización en GitLab' : 'GitLab no autorizó la conexión')
      }
      const code = url.searchParams.get('code')
      if (!code) return send(res, 400, page(false))
      settled = true
      cleanup()
      let finished = false
      resolve({
        code,
        finish: (ok) => {
          if (finished) return
          finished = true
          send(res, 200, page(ok))
          server.close()
        }
      })
    })
    const cleanup = (): void => {
      clearTimeout(timer)
      o.signal.removeEventListener('abort', onAbort)
    }
    const fail = (message: string): void => {
      if (settled) return
      settled = true
      cleanup()
      server.close()
      reject(new Error(message))
    }
    const onAbort = (): void => fail('Se canceló la conexión')
    const timer = setTimeout(() => fail('Nadie volvió de GitLab en 5 minutos'), o.timeoutMs)
    o.signal.addEventListener('abort', onAbort, { once: true })
    server.on('error', (e: NodeJS.ErrnoException) =>
      fail(e.code === 'EADDRINUSE' ? `El puerto ${o.port} está ocupado: cierra lo que lo usa y vuelve a intentar` : 'No se pudo esperar la vuelta de GitLab')
    )
    if (o.signal.aborted) return onAbort()
    server.listen(o.port, '127.0.0.1', () => o.onListening?.())
  })
}

async function post(f: typeof fetch, url: string, params: Record<string, string>): Promise<Response> {
  try {
    return await f(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
      body: new URLSearchParams(params).toString(),
      // Nunca se sigue una redirección: los tokens no deben salir del host.
      redirect: 'error',
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS)
    })
  } catch (e) {
    const timeout = e instanceof Error && (e.name === 'TimeoutError' || e.name === 'AbortError')
    throw new GitlabApiError(timeout ? 'GitLab tardó demasiado en responder' : 'No se pudo conectar con GitLab')
  }
}

// Ninguna respuesta de error llega al mensaje: los mensajes son fijos.
async function tokenRequest(f: typeof fetch, base: string, params: Record<string, string>): Promise<OAuthTokens> {
  const res = await post(f, `${base}/oauth/token`, params)
  if (res.status === 400 || res.status === 401) throw new GitlabAuthError()
  if (!res.ok) throw new GitlabApiError(`GitLab respondió con el código ${res.status}`)
  let body: unknown
  try {
    body = await res.json()
  } catch {
    throw new GitlabApiError(NOT_UNDERSTOOD)
  }
  const b = (typeof body === 'object' && body !== null ? body : {}) as Record<string, unknown>
  const access = b.access_token
  const refresh = b.refresh_token
  if (typeof access !== 'string' || typeof refresh !== 'string' || !isTokenFormat(access) || !isTokenFormat(refresh)) {
    throw new GitlabApiError(NOT_UNDERSTOOD)
  }
  const expires = typeof b.expires_in === 'number' && b.expires_in > 0 ? b.expires_in : DEFAULT_EXPIRES_S
  return { accessToken: access, refreshToken: refresh, expiresIn: expires }
}

export function exchangeCode(
  f: typeof fetch,
  o: { base: string; appId: string; code: string; verifier: string; redirectUri: string }
): Promise<OAuthTokens> {
  return tokenRequest(f, o.base, {
    client_id: o.appId,
    code: o.code,
    grant_type: 'authorization_code',
    redirect_uri: o.redirectUri,
    code_verifier: o.verifier
  })
}

// Cada renovación trae un refresh token nuevo; el anterior deja de servir.
export function refreshTokens(
  f: typeof fetch,
  o: { base: string; appId: string; refreshToken: string; redirectUri: string }
): Promise<OAuthTokens> {
  return tokenRequest(f, o.base, {
    client_id: o.appId,
    refresh_token: o.refreshToken,
    grant_type: 'refresh_token',
    redirect_uri: o.redirectUri
  })
}

// Al desconectar se avisa a GitLab; si falla, da igual: el token se borra igual.
export async function revokeToken(f: typeof fetch, o: { base: string; appId: string; token: string }): Promise<void> {
  try {
    await post(f, `${o.base}/oauth/revoke`, { client_id: o.appId, token: o.token })
  } catch {
    // sin red o sin respuesta: no importa
  }
}
