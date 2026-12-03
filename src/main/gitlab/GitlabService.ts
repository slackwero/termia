import type { JobExplainRequest } from '../../shared/explain'
import {
  isFinal,
  type GitlabConnectResult,
  type GitlabConsoleGroup,
  type GitlabJob,
  type GitlabOverview,
  type GitlabPipeline,
  type GitlabRepoBlock,
  type PipelineDetail,
  type PipelineFindings
} from '../../shared/gitlab'
import { redactPemBlocks, redactSecrets } from '../../shared/redact'
import { cleanText } from '../../shared/sanitize'
import { configErrorFor, type ConfigResult } from '../config/localConfig'
import type { runCommand } from '../exec/run'
import type { ToolEnv } from '../exec/toolEnv'
import type { TestOverrides } from '../testOverrides'
import {
  fetchBridges,
  fetchFindings,
  fetchJob,
  fetchJobLogTail,
  fetchJobs,
  fetchPipeline,
  fetchProject,
  fetchUser,
  GitlabApiError,
  GitlabAuthError,
  type ApiAuth,
  type ApiDeps,
  type RawPipeline
} from './api'
import type { ConsoleLinks, LinkedRepo } from './ConsoleLinks'
import type { FollowStore } from './FollowStore'
import type { LocalRepos } from './localRepos'
import type { PipelineWatch, WatchEntry } from './PipelineWatch'
import type { RepoActivity } from './RepoActivity'
import { deleteSecret, OAUTH_ITEM, patItem, readSecret, saveSecret } from './keychain'
import { authorizeUrl, exchangeCode, pkce, refreshTokens, revokeToken, waitForCallback } from './oauth'

// Corto: la interfaz consulta cada 15 s con algo corriendo, y cada repo ya tiene
// su propio caché (ver RepoActivity). Esto solo junta pedidos casi simultáneos.
const CACHE_MS = 5_000
export const REPOS_PER_GROUP = 8
// Los repos que se cargan en una vuelta, entre todas las carpetas (sin contar las desplegadas).
export const REPOS_PER_ROUND = 24
export const LOG_TAIL_BYTES = 262_144
const WATCH_MS = 15_000
const WATCH_MAX = 20
const PROJECT_MISS_MS = 10 * 60_000
const UNREADABLE_PROJECT = 'No se pudo leer este proyecto'
const LOAD_PARALLEL = 4

// Corre las tareas de a `limit` a la vez.
async function runLimited(jobs: ReadonlyArray<() => Promise<void>>, limit: number): Promise<void> {
  let next = 0
  const worker = async (): Promise<void> => {
    while (next < jobs.length) await jobs[next++]!()
  }
  await Promise.all(Array.from({ length: Math.min(limit, jobs.length) }, worker))
}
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
  links: Pick<ConsoleLinks, 'groups' | 'folderOf'>
  activity: Pick<RepoActivity, 'load'>
  watch: Pick<PipelineWatch, 'observe' | 'watching' | 'forget' | 'forgetProject'>
  follows: Pick<FollowStore, 'follow' | 'hide' | 'hidden'>
  repos: Pick<LocalRepos, 'resolve'>
  explain: (r: JobExplainRequest) => Promise<string>
  pickFolder: () => Promise<string | null>
}

type Project = { id: number; path: string; name: string }

// El log de un job, listo para mostrar: sin marcas de sección de GitLab, sin
// colores ni controles y sin secretos.
export function cleanJobLog(raw: string): string {
  const noSections = raw.replace(/section_(?:start|end):\d+:[A-Za-z0-9_.-]+(?:\[[^\]\n]*\])?\r?(?:\x1b\[0K)?/g, '')
  return redactSecrets(redactPemBlocks(redactCutKey(cleanText(noSections, Number.MAX_SAFE_INTEGER))))
}

// El final de un log puede empezar a mitad de una clave privada: hay un END sin
// su BEGIN antes. Se oculta desde el principio hasta ese END.
function redactCutKey(text: string): string {
  const end = /-----END [A-Z ]*PRIVATE KEY[A-Z ]*-----/.exec(text)
  if (!end || /-----BEGIN [A-Z ]*PRIVATE KEY/.test(text.slice(0, end.index))) return text
  return `[oculto]${text.slice(end.index + end[0].length)}`
}

function placeholder(r: LinkedRepo, path: string, project: Project | null, extra: Partial<GitlabRepoBlock>): GitlabRepoBlock {
  return {
    projectPath: path,
    projectId: project?.id ?? null,
    name: project?.name ?? path.split('/').pop() ?? path,
    origin: r.origin,
    clone: r.clone,
    branch: r.branch,
    lastActive: r.lastActive,
    missing: false,
    deferred: false,
    error: null,
    mrs: [],
    pipelines: [],
    branchPipeline: null,
    branchMr: null,
    ...extra
  }
}

function plainPipeline(raw: RawPipeline): GitlabPipeline {
  return {
    id: raw.id,
    projectId: raw.projectId,
    ref: raw.ref,
    status: raw.status,
    url: raw.url,
    updatedAt: raw.updatedAt,
    finishedAt: raw.finishedAt,
    progress: null,
    failedJobs: [],
    security: null
  }
}

type Auth = (ApiAuth & { via: 'oauth' | 'pat' }) | 'none' | 'rejected'

function messageOf(e: unknown): string {
  if (e instanceof GitlabAuthError) return 'GitLab rechazó la autorización'
  if (e instanceof GitlabApiError || e instanceof Error) return e.message
  return 'No se pudo conectar con GitLab'
}

// GitLab: lo que se mueve en los repos de las consolas abiertas. Conecta con OAuth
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
  // Carpetas cuyos repos se cargan todos (se desplegó «y N repos más»).
  private readonly expanded = new Set<string>()
  // Proyectos resueltos (por número y por ruta) y los que no se pudieron leer.
  private readonly projects = new Map<string, Project>()
  private readonly projectMisses = new Map<string, number>()
  // Lo que la interfaz puede pedir: los proyectos y carpetas del último resumen,
  // más los proyectos hijos de los pipelines desplegados.
  private allowed = new Map<number, string | null>()
  private readonly downstream = new Set<number>()
  private folders = new Set<string>()
  // Los hallazgos de los pipelines terminados, que ya no cambian.
  private readonly findingsCache = new Map<number, PipelineFindings>()
  private watchTimer: ReturnType<typeof setInterval> | null = null
  // Sube al desconectar: una carga que empezó antes no se guarda en el caché.
  private gen = 0
  // Sube al ocultar un repo: una carga que empezó antes no vigila lo que vio.
  private hides = 0
  private ticking = false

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

  // `fresh` salta el caché (el botón Actualizar). Dos pedidos a la vez comparten
  // la misma carga. Solo el token va en fila (una renovación doble gastaría el
  // refresh token): la carga en sí corre fuera, para que desplegar un pipeline,
  // ver un log o Explicar no la esperen.
  // `regroup` (al abrir la vista o cambiar las consolas) salta el caché corto del
  // resumen para ver consolas nuevas o un `cd`, sin pedirle a los repos datos
  // frescos; `fresh` además vuelve a pedir todo a GitLab.
  overview(opts: { fresh?: boolean; expand?: readonly string[]; regroup?: boolean } = {}): Promise<GitlabOverview> {
    let grew = false
    for (const f of opts.expand ?? []) {
      if (this.expanded.has(f)) continue
      this.expanded.add(f)
      grew = true
    }
    // Desplegar «y N repos más» no pide datos frescos: los repos nuevos no tienen caché.
    const fresh = opts.fresh === true
    const bypass = fresh || grew || opts.regroup === true
    if (!bypass && this.cache && this.now() < this.cache.until) return Promise.resolve(this.cache.value)
    if (this.inflight) {
      if (!bypass) return this.inflight
      // Esa carga pudo leer las consolas antes del cambio: se espera y se hace otra.
      return this.inflight.catch(() => undefined).then(() => this.overview({ fresh, regroup: true }))
    }
    const p = this.loadAndCache(fresh).finally(() => {
      if (this.inflight === p) this.inflight = null
    })
    this.inflight = p
    return p
  }

  private async loadAndCache(fresh = false): Promise<GitlabOverview> {
    const gen = this.gen
    const value = await this.load(fresh)
    // Desconectado o rechazado no se guarda: al conectar, el próximo pedido lo ve.
    // Una carga que empezó antes de desconectar tampoco: ya no vale.
    if (gen === this.gen) this.cache = value.status === 'ok' || value.status === 'error' ? { until: this.now() + CACHE_MS, value } : null
    return value
  }

  private async load(fresh = false): Promise<GitlabOverview> {
    const { config, error } = await this.d.loadConfig()
    const canConnect = config.gitlab.appId !== null
    const configError = configErrorFor(error, 'gitlab')
    let via: 'oauth' | 'pat' | null = null
    try {
      let auth = await this.serial(() => this.auth(config.gitlab.appId, config.gitlab.secret, false))
      for (let attempt = 0; ; attempt++) {
        if (auth === 'none') return { status: 'disconnected', canConnect, configError }
        if (auth === 'rejected') return { status: 'rejected', canConnect, configError }
        via = auth.via
        try {
          return await this.list(auth, canConnect, fresh)
        } catch (e) {
          if (!(e instanceof GitlabAuthError)) throw e
          // Un 401 con OAuth: se renueva una vez y se reintenta. Con token personal, no hay arreglo.
          if (auth.via === 'pat' || attempt > 0) {
            if (auth.via === 'oauth') await this.serial(() => this.forgetOAuth(this.knownRefresh))
            return { status: 'rejected', canConnect, configError }
          }
          auth = await this.serial(() => this.auth(config.gitlab.appId, config.gitlab.secret, true))
        }
      }
    } catch (e) {
      return { status: 'error', user: this.user, via, canConnect, message: messageOf(e) }
    }
  }

  private apiFor(auth: ApiAuth): ApiDeps {
    return { fetch: this.fetch, apiBase: `${this.base}/api/v4`, auth }
  }

  private async list(auth: ApiAuth & { via: 'oauth' | 'pat' }, canConnect: boolean, fresh = false): Promise<GitlabOverview> {
    const api = this.apiFor(auth)
    this.user ??= await fetchUser(api)
    const user = this.user
    const hides = this.hides
    // Actualizar vuelve a intentar los proyectos que no se pudieron leer.
    if (fresh) this.projectMisses.clear()
    const linked = await this.d.links.groups()
    const groups: GitlabConsoleGroup[] = []
    const allowed = new Map<number, string | null>()
    // Los repos que se pueden cargar, con su turno entre los de su carpeta.
    const candidates: Array<{ group: number; turn: number; slot: number; repo: LinkedRepo; project: Project }> = []
    for (const g of linked) {
      const hidden = this.d.follows.hidden(g.folder)
      const seen = new Set<string>()
      const repos: GitlabRepoBlock[] = []
      let turn = 0
      for (const r of g.repos) {
        if (r.missing) {
          if (seen.has(r.ref)) continue
          seen.add(r.ref)
          repos.push(placeholder(r, r.ref, null, { missing: true }))
          continue
        }
        const project = await this.project(api, r.ref)
        if (!project) {
          // Lo que tocó Claude y no se puede leer no se muestra: no es del usuario.
          if (r.origin !== 'claude' && !seen.has(r.ref)) repos.push(placeholder(r, r.ref, null, { error: UNREADABLE_PROJECT }))
          seen.add(r.ref)
          continue
        }
        if (seen.has(project.path) || (r.origin === 'claude' && hidden.has(project.path))) continue
        seen.add(project.path)
        allowed.set(project.id, project.path)
        candidates.push({ group: groups.length, turn: turn++, slot: repos.length, repo: r, project })
        repos.push(placeholder(r, project.path, project, { deferred: true }))
      }
      groups.push({ folder: g.folder, consoleIds: g.consoleIds, repos })
    }
    // Una carpeta desplegada carga todos los suyos. En las demás, hasta 8 por
    // carpeta y 24 en total, por turnos: primero el primero de cada carpeta (el
    // de la carpeta de la consola), después el segundo, y así.
    const expanded = (c: (typeof candidates)[number]): boolean => this.expanded.has(groups[c.group]!.folder)
    const chosen = [
      ...candidates.filter(expanded),
      ...candidates
        .filter((c) => !expanded(c) && c.turn < REPOS_PER_GROUP)
        .sort((a, b) => a.turn - b.turn || a.group - b.group)
        .slice(0, REPOS_PER_ROUND)
    ]
    for (const c of chosen) groups[c.group]!.repos[c.slot] = placeholder(c.repo, c.project.path, c.project, {})
    // Se cargan de a cuatro a la vez; cada uno queda en su lugar.
    await runLimited(
      chosen.map((c) => async () => {
        groups[c.group]!.repos[c.slot] = await this.d.activity.load(api, user, c.repo, c.project, { fresh })
      }),
      LOAD_PARALLEL
    )
    const entries: WatchEntry[] = []
    for (const block of groups.flatMap((g) => g.repos)) {
      if (block.deferred || block.missing || block.error) continue
      const failed = (p: GitlabPipeline): string | null => p.failedJobs[0]?.name ?? null
      for (const m of block.mrs) if (m.pipeline) entries.push({ pipeline: m.pipeline, repo: block.name, label: `!${m.iid}`, failedJob: failed(m.pipeline) })
      for (const p of block.pipelines) entries.push({ pipeline: p, repo: block.name, label: p.ref, failedJob: failed(p) })
      const bp = block.branchPipeline
      if (bp) entries.push({ pipeline: bp, repo: block.name, label: block.branchMr ? `!${block.branchMr}` : bp.ref, failedJob: failed(bp) })
    }
    this.allowed = allowed
    this.folders = new Set(groups.map((g) => g.folder))
    // Si se ocultó un repo mientras cargaba, lo de esta vuelta puede traerlo: se
    // vigila desde la siguiente (lo que ya se vigilaba sigue, y avisa igual).
    if (hides === this.hides) this.d.watch.observe(entries)
    return { status: 'ok', user, via: auth.via, canConnect, groups }
  }

  // Un proyecto por número o por ruta, con caché. null si GitLab no lo deja leer
  // (y no se vuelve a pedir por 10 minutos). Un 401 se deja pasar.
  private async project(api: ApiDeps, ref: string): Promise<Project | null> {
    const known = this.projects.get(ref)
    if (known) return known
    const miss = this.projectMisses.get(ref)
    if (miss !== undefined && this.now() < miss) return null
    try {
      const p = await fetchProject(api, ref)
      for (const k of [ref, String(p.id), p.path]) this.projects.set(k, p)
      while (this.projects.size > 1500) this.projects.delete(this.projects.keys().next().value!)
      return p
    } catch (e) {
      if (e instanceof GitlabAuthError) throw e
      // Solo se recuerda lo que GitLab no deja leer; un error pasajero se reintenta en la próxima vuelta.
      if (!(e instanceof GitlabApiError) || (e.status !== 403 && e.status !== 404)) return null
      this.projectMisses.set(ref, this.now() + PROJECT_MISS_MS)
      while (this.projectMisses.size > 500) this.projectMisses.delete(this.projectMisses.keys().next().value!)
      return null
    }
  }

  // La ruta de un proyecto que la interfaz puede pedir, o un error.
  private allowedPath(projectId: number): string | null {
    if (this.allowed.has(projectId)) return this.allowed.get(projectId) ?? null
    if (this.downstream.has(projectId)) return null
    throw new GitlabApiError('Ese proyecto no está en tus consolas')
  }

  // Corre una consulta con el token vigente; ante un 401, renueva una vez y reintenta.
  private async withApi<T>(job: (api: ApiDeps) => Promise<T>): Promise<T> {
    const get = async (force: boolean): Promise<ApiDeps> => {
      const { config } = await this.d.loadConfig()
      const auth = await this.serial(() => this.auth(config.gitlab.appId, config.gitlab.secret, force))
      if (auth === 'none' || auth === 'rejected') throw new GitlabApiError('No hay conexión con GitLab')
      return this.apiFor(auth)
    }
    try {
      return await job(await get(false))
    } catch (e) {
      if (!(e instanceof GitlabAuthError)) throw e
      return job(await get(true))
    }
  }

  // Las etapas y jobs de un pipeline y sus bridges. Los hallazgos se piden
  // aparte (findings): pueden ser varias páginas, y desplegar no los espera.
  async pipeline(projectId: number, pipelineId: number): Promise<PipelineDetail> {
    this.allowedPath(projectId)
    return this.withApi(async (api) => {
      const [jobs, bridges] = await Promise.all([fetchJobs(api, projectId, pipelineId), fetchBridges(api, projectId, pipelineId)])
      const stages: PipelineDetail['stages'] = []
      for (const j of [...jobs].sort((a, b) => a.id - b.id)) {
        let st = stages.find((s) => s.name === j.stage)
        if (!st) stages.push((st = { name: j.stage, jobs: [] as GitlabJob[] }))
        st.jobs.push(j)
      }
      for (const b of bridges) {
        if (!b.downstream) continue
        this.downstream.add(b.downstream.projectId)
        while (this.downstream.size > 500) this.downstream.delete(this.downstream.values().next().value!)
      }
      return { stages, bridges }
    })
  }

  // Los hallazgos de seguridad de un pipeline terminado, con su enlace. null si
  // GitLab no los da. Se guardan: un pipeline terminado ya no cambia.
  async findings(projectId: number, pipelineId: number): Promise<PipelineFindings | null> {
    const path = this.allowedPath(projectId)
    if (!path) return null
    const known = this.findingsCache.get(pipelineId)
    if (known) return known
    return this.withApi(async (api) => {
      const raw = await fetchPipeline(api, projectId, pipelineId)
      if (!isFinal(raw.status) || raw.iid === null) return null
      const found = await fetchFindings(api, path, raw.iid)
      if (!found) return null
      // Un hallazgo sin vulnerabilidad propia (de una rama) lleva a la pestaña de seguridad del pipeline.
      const tab = raw.url ? `${raw.url}/security` : null
      const out = { findings: found.findings.map((f) => ({ ...f, url: f.url ?? tab })), more: !found.complete }
      this.findingsCache.set(pipelineId, out)
      while (this.findingsCache.size > 100) this.findingsCache.delete(this.findingsCache.keys().next().value!)
      return out
    })
  }

  // El final del log de un job, sin secretos ni colores.
  async jobLog(projectId: number, jobId: number): Promise<string> {
    this.allowedPath(projectId)
    return cleanJobLog(await this.withApi((api) => fetchJobLogTail(api, projectId, jobId, LOG_TAIL_BYTES)))
  }

  // Le pide a Claude que explique un job que falló. Devuelve el id de la explicación.
  async explainJob(projectId: number, jobId: number): Promise<string> {
    const path = this.allowedPath(projectId)
    const { job, log } = await this.withApi(async (api) => ({
      job: await fetchJob(api, projectId, jobId),
      log: await fetchJobLogTail(api, projectId, jobId, LOG_TAIL_BYTES)
    }))
    return this.d.explain({ project: path ?? String(projectId), job: job.name, stage: job.stage, ref: job.ref, log: cleanJobLog(log) })
  }

  // Seguir un clon local en la carpeta de una consola: el selector de carpetas
  // se abre aquí, así que la ruta nunca viene de la interfaz.
  async follow(consoleId: string): Promise<{ ok: boolean; message?: string }> {
    const folder = await this.d.links.folderOf(consoleId)
    if (!folder) return { ok: false, message: 'Esa consola ya no está abierta' }
    const dir = await this.d.pickFolder()
    if (!dir) return { ok: false }
    const repo = await this.d.repos.resolve(dir)
    if (!repo?.project) return { ok: false, message: 'Esa carpeta no es un clon de un repo de gitlab.com' }
    await this.d.follows.follow(folder, repo.root, repo.project)
    this.cache = null
    return { ok: true }
  }

  async hide(folder: string, projectPath: string): Promise<void> {
    if (!this.folders.has(folder)) throw new GitlabApiError('Esa carpeta no está en tus consolas')
    this.hides++
    await this.d.follows.hide(folder, projectPath)
    // Ni un aviso más por lo que ya se vigilaba de ese repo. Si otra carpeta lo
    // sigue mostrando, la vuelta siguiente lo vuelve a vigilar.
    const project = this.projects.get(projectPath)
    if (project) this.d.watch.forgetProject(project.id)
    this.cache = null
  }

  // Una vuelta de vigilancia: pide el estado de los pipelines que se vieron sin
  // terminar, para avisar aunque la ventana esté oculta.
  async watchTick(): Promise<void> {
    const list = this.d.watch.watching().slice(0, WATCH_MAX)
    if (list.length === 0) return
    try {
      await this.withApi(async (api) => {
        const entries: WatchEntry[] = []
        for (const w of list) {
          let raw: RawPipeline
          try {
            raw = await fetchPipeline(api, w.projectId, w.pipelineId)
          } catch (e) {
            if (e instanceof GitlabAuthError) throw e
            // GitLab ya no lo tiene (borrado, o sin acceso): se deja de vigilar.
            if (e instanceof GitlabApiError && (e.status === 404 || e.status === 403)) this.d.watch.forget(w.projectId, w.pipelineId)
            continue
          }
          let failedJob: string | null = null
          if (raw.status === 'failed') failedJob = (await fetchJobs(api, w.projectId, w.pipelineId).catch(() => [])).find((j) => j.status === 'failed')?.name ?? null
          entries.push({ pipeline: plainPipeline(raw), repo: w.repo, label: w.label, failedJob })
        }
        this.d.watch.observe(entries)
      })
    } catch {
      // Sin conexión o GitLab caído: se intenta en la próxima vuelta.
    }
  }

  startWatchLoop(intervalMs = WATCH_MS): void {
    this.stopWatchLoop()
    this.watchTimer = setInterval(() => {
      if (this.ticking) return
      this.ticking = true
      void this.watchTick().finally(() => (this.ticking = false))
    }, intervalMs)
  }

  stopWatchLoop(): void {
    if (this.watchTimer) clearInterval(this.watchTimer)
    this.watchTimer = null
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
    await this.serial(async () => {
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
      this.gen++
    })
    this.inflight = null
    return this.loadAndCache()
  }
}
