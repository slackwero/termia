import type { GitlabConnectResult, GitlabOverview } from '../../shared/gitlab'
import { configErrorFor, type ConfigResult } from '../config/localConfig'
import type { runCommand } from '../exec/run'
import type { ToolEnv } from '../exec/toolEnv'
import type { TestOverrides } from '../testOverrides'
import { fetchMyMergeRequests, fetchUser, GitlabApiError, GitlabAuthError, type ApiAuth } from './api'
import { deleteSecret, OAUTH_ITEM, patItem, readSecret, saveSecret } from './keychain'
import { authorizeUrl, exchangeCode, pkce, refreshTokens, revokeToken, waitForCallback } from './oauth'

const CACHE_MS = 15_000
const EXPIRY_MARGIN_MS = 60_000
const CALLBACK_TIMEOUT_MS = 5 * 60_000
const DEFAULT_BASE = 'https://gitlab.com'
const DEFAULT_PORT = 7181
const CANCELED = 'Se canceló la conexión'
const SECURITY_BIN = '/usr/bin/security'

interface Deps {
  run: typeof runCommand
  tools: ToolEnv
  loadConfig: () => Promise<ConfigResult>
  overrides: TestOverrides
  openExternal: (url: string) => void
  focusApp: () => void
  fetch?: typeof fetch
  now?: () => number
}

type Auth = (ApiAuth & { via: 'oauth' | 'pat' }) | 'none' | 'rejected'

function messageOf(e: unknown): string {
  if (e instanceof GitlabAuthError) return 'GitLab rechazó la autorización'
  if (e instanceof GitlabApiError || e instanceof Error) return e.message
  return 'No se pudo conectar con GitLab'
}

// GitLab global: tus merge requests abiertos en gitlab.com. Conecta con OAuth
// (PKCE y vuelta a 127.0.0.1); el token de acceso vive en memoria y el refresh
// token en el Llavero. Sin OAuth, sirve de respaldo un token personal guardado
// con termia-secreto.
export class GitlabService {
  private readonly now: () => number
  private readonly fetch: typeof fetch
  private access: { token: string; expiresAt: number } | null = null
  private user: string | null = null
  // El último refresh token que esta instancia leyó o guardó: lo único que puede borrar.
  private knownRefresh: string | null = null
  private cache: { until: number; value: GitlabOverview } | null = null
  private inflight: Promise<GitlabOverview> | null = null
  private connecting: { abort: AbortController; done: Promise<GitlabConnectResult> } | null = null
  // Cargar, terminar de conectar y desconectar van en fila: así Desconectar nunca
  // llega en medio de una renovación que después guardaría un token nuevo.
  private queue: Promise<unknown> = Promise.resolve()

  constructor(private readonly d: Deps) {
    this.now = d.now ?? Date.now
    this.fetch = d.fetch ?? fetch
  }

  private get base(): string {
    return this.d.overrides.gitlabBase ?? DEFAULT_BASE
  }

  private get port(): number {
    return this.d.overrides.gitlabCallbackPort ?? DEFAULT_PORT
  }

  private get redirectUri(): string {
    return `http://127.0.0.1:${this.port}/callback`
  }

  private get security(): string {
    return this.d.overrides.securityBin ?? SECURITY_BIN
  }

  private serial<T>(job: () => Promise<T>): Promise<T> {
    const result = this.queue.then(job, job)
    this.queue = result.then(
      () => undefined,
      () => undefined
    )
    return result
  }

  // `fresh` salta el caché de 15 s (el botón Actualizar). Dos pedidos a la vez
  // comparten la misma carga: una renovación doble gastaría el refresh token.
  overview(opts: { fresh?: boolean } = {}): Promise<GitlabOverview> {
    if (!opts.fresh && this.cache && this.now() < this.cache.until) return Promise.resolve(this.cache.value)
    if (this.inflight) return this.inflight
    const p = this.serial(() => this.loadAndCache()).finally(() => {
      if (this.inflight === p) this.inflight = null
    })
    this.inflight = p
    return p
  }

  private async loadAndCache(): Promise<GitlabOverview> {
    const value = await this.load()
    // Desconectado o rechazado no se guarda: al conectar, el próximo pedido lo ve.
    this.cache = value.status === 'ok' || value.status === 'error' ? { until: this.now() + CACHE_MS, value } : null
    return value
  }

  private async load(): Promise<GitlabOverview> {
    const { config, error } = await this.d.loadConfig()
    const canConnect = config.gitlab.appId !== null
    const configError = configErrorFor(error, 'gitlab')
    let via: 'oauth' | 'pat' | null = null
    try {
      let auth = await this.auth(config.gitlab.appId, config.gitlab.secret, false)
      for (let attempt = 0; ; attempt++) {
        if (auth === 'none') return { status: 'disconnected', canConnect, configError }
        if (auth === 'rejected') return { status: 'rejected', canConnect, configError }
        via = auth.via
        try {
          return await this.list(auth, canConnect)
        } catch (e) {
          if (!(e instanceof GitlabAuthError)) throw e
          // Un 401 con OAuth: se renueva una vez y se reintenta. Con token personal, no hay arreglo.
          if (auth.via === 'pat' || attempt > 0) {
            if (auth.via === 'oauth') await this.forgetOAuth(this.knownRefresh)
            return { status: 'rejected', canConnect, configError }
          }
          auth = await this.auth(config.gitlab.appId, config.gitlab.secret, true)
        }
      }
    } catch (e) {
      return { status: 'error', user: this.user, via, canConnect, message: messageOf(e) }
    }
  }

  private async list(auth: ApiAuth & { via: 'oauth' | 'pat' }, canConnect: boolean): Promise<GitlabOverview> {
    const api = { fetch: this.fetch, apiBase: `${this.base}/api/v4`, auth }
    this.user ??= await fetchUser(api)
    const mrs = await fetchMyMergeRequests(api)
    return { status: 'ok', user: this.user, via: auth.via, canConnect, mrs }
  }

  // El token con que se habla con GitLab: el de acceso en memoria si sigue
  // vigente; si no, uno nuevo con el refresh token; si no, el token personal.
  private async auth(appId: string | null, secret: string, force: boolean): Promise<Auth> {
    if (!force && this.access && this.now() < this.access.expiresAt - EXPIRY_MARGIN_MS) {
      return { kind: 'oauth', via: 'oauth', token: this.access.token }
    }
    this.access = null
    const env = await this.d.tools.env()
    const refresh = appId ? await readSecret(this.d.run, this.security, OAUTH_ITEM, env) : null
    if (appId && refresh) {
      let tokens
      try {
        tokens = await refreshTokens(this.fetch, { base: this.base, appId, refreshToken: refresh, redirectUri: this.redirectUri })
      } catch (e) {
        if (!(e instanceof GitlabAuthError)) throw e
        await this.forgetOAuth(refresh)
        return 'rejected'
      }
      // GitLab ya invalidó el refresh anterior: el nuevo se guarda antes de usar el acceso.
      await saveSecret(this.d.run, this.security, OAUTH_ITEM, tokens.refreshToken)
      this.knownRefresh = tokens.refreshToken
      this.access = { token: tokens.accessToken, expiresAt: this.now() + tokens.expiresIn * 1000 }
      return { kind: 'oauth', via: 'oauth', token: tokens.accessToken }
    }
    const pat = await readSecret(this.d.run, this.security, patItem(secret), env)
    return pat ? { kind: 'pat', via: 'pat', token: pat } : 'none'
  }

  // La app de desarrollo y la instalada comparten el ítem: si otra instancia ya
  // rotó el refresh token, ese ítem es suyo y no se borra.
  private async forgetOAuth(known: string | null): Promise<void> {
    this.access = null
    this.user = null
    this.knownRefresh = null
    const current = await readSecret(this.d.run, this.security, OAUTH_ITEM, await this.d.tools.env())
    if (current !== null && current === known) await deleteSecret(this.d.run, this.security, OAUTH_ITEM)
  }

  // Abre GitLab en el navegador y espera la vuelta. Un Conectar nuevo cancela al
  // anterior y espera a que suelte el puerto; varios a la vez hacen fila, y solo
  // el último llega a escuchar (los intermedios se cancelan sin abrir nada).
  async connect(): Promise<GitlabConnectResult> {
    const previous = this.connecting
    previous?.abort.abort()
    const abort = new AbortController()
    const done = (async (): Promise<GitlabConnectResult> => {
      if (previous) await previous.done.catch(() => undefined)
      if (abort.signal.aborted) return { ok: false, message: CANCELED }
      return this.runConnect(abort.signal)
    })()
    this.connecting = { abort, done }
    try {
      return await done
    } finally {
      if (this.connecting?.done === done) this.connecting = null
    }
  }

  cancelConnect(): void {
    this.connecting?.abort.abort()
  }

  private async runConnect(signal: AbortSignal): Promise<GitlabConnectResult> {
    const { config } = await this.d.loadConfig()
    const appId = config.gitlab.appId
    if (!appId) return { ok: false, message: 'Falta gitlab.aplicacion en config.json' }
    const { verifier, challenge, state } = pkce()
    const url = authorizeUrl({ base: this.base, appId, redirectUri: this.redirectUri, state, challenge })
    let callback
    try {
      callback = await waitForCallback({
        port: this.port,
        state,
        timeoutMs: CALLBACK_TIMEOUT_MS,
        signal,
        onListening: () => this.d.openExternal(url)
      })
    } catch (e) {
      return { ok: false, message: messageOf(e) }
    }
    try {
      await this.serial(async () => {
        const tokens = await exchangeCode(this.fetch, { base: this.base, appId, code: callback.code, verifier, redirectUri: this.redirectUri })
        const user = await fetchUser({ fetch: this.fetch, apiBase: `${this.base}/api/v4`, auth: { kind: 'oauth', token: tokens.accessToken } })
        await saveSecret(this.d.run, this.security, OAUTH_ITEM, tokens.refreshToken)
        this.knownRefresh = tokens.refreshToken
        this.access = { token: tokens.accessToken, expiresAt: this.now() + tokens.expiresIn * 1000 }
        this.user = user
        this.cache = null
      })
    } catch (e) {
      callback.finish(false)
      return { ok: false, message: messageOf(e) }
    }
    callback.finish(true)
    try {
      this.d.focusApp()
    } catch {
      // traer la ventana al frente es un adorno: la conexión ya quedó hecha
    }
    // Una carga que empezó antes de guardar traería el estado viejo: se pide otra.
    this.inflight = null
    return { ok: true, overview: await this.overview({ fresh: true }) }
  }

  // Borra solo la vía en uso: con OAuth, revoca en GitLab (si falla, da igual) y
  // borra la conexión; con token personal, borra ese token. Devuelve el estado que
  // queda (con OAuth borrado, puede seguir conectado por el token personal).
  async disconnect(): Promise<GitlabOverview> {
    this.cancelConnect()
    return this.serial(async () => {
      const { config } = await this.d.loadConfig()
      const env = await this.d.tools.env()
      const refresh = await readSecret(this.d.run, this.security, OAUTH_ITEM, env)
      if (refresh) {
        if (config.gitlab.appId) await revokeToken(this.fetch, { base: this.base, appId: config.gitlab.appId, token: refresh })
        await deleteSecret(this.d.run, this.security, OAUTH_ITEM)
      } else {
        await deleteSecret(this.d.run, this.security, patItem(config.gitlab.secret))
      }
      this.access = null
      this.user = null
      this.cache = null
      return this.loadAndCache()
    })
  }
}
