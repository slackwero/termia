import type { ForgeOverview } from '../../shared/forge'
import { configErrorFor, type ConfigResult } from '../config/localConfig'
import type { ToolEnv } from '../exec/toolEnv'
import type { runCommand } from '../exec/run'
import type { TestOverrides } from '../testOverrides'
import { githubOverview } from './github'
import { gitlabOverview, readGitlabToken } from './gitlab'
import { forgeKindFor, parseRemoteUrl } from './remote'

const CACHE_MS = 15_000
const GIT_TIMEOUT_MS = 3000
const SECURITY_BIN = '/usr/bin/security'

interface Deps {
  run: typeof runCommand
  tools: ToolEnv
  loadConfig: () => Promise<ConfigResult>
  overrides: TestOverrides
  fetch?: typeof fetch
  now?: () => number
}

// Pide a GitHub (por `gh`) o a GitLab (por su API) los PR/MR abiertos y el
// pipeline de la rama. El token de GitLab sale del Llavero solo aquí, justo
// antes de pedir, y no se guarda.
export class ForgeService {
  private readonly now: () => number
  private readonly cache = new Map<string, { until: number; value: ForgeOverview }>()
  private readonly inflight = new Map<string, Promise<ForgeOverview>>()

  constructor(private readonly d: Deps) {
    this.now = d.now ?? Date.now
  }

  // `fresh` salta el caché de 15 s (el botón Actualizar).
  overview(root: string, branch: string | null, opts: { fresh?: boolean } = {}): Promise<ForgeOverview> {
    const key = `${root}\0${branch ?? ''}`
    const hit = this.cache.get(key)
    if (!opts.fresh && hit && this.now() < hit.until) return Promise.resolve(hit.value)
    const pending = this.inflight.get(key)
    if (pending) return pending
    const p = this.load(root, branch)
      .then((value) => {
        // Sin token o sin sesión no se guarda: al guardarlo, el próximo refresco lo ve.
        const now = this.now()
        for (const [k, e] of this.cache) if (now >= e.until) this.cache.delete(k)
        if (value.status !== 'needs-auth') this.cache.set(key, { until: now + CACHE_MS, value })
        return value
      })
      .finally(() => this.inflight.delete(key))
    this.inflight.set(key, p)
    return p
  }

  private async load(root: string, branch: string | null): Promise<ForgeOverview> {
    try {
      const env = await this.d.tools.env()
      const r = await this.d.run('git', ['-C', root, 'remote', 'get-url', 'origin'], { timeoutMs: GIT_TIMEOUT_MS, env })
      const url = r.code === 0 ? r.stdout.trim() : ''
      if (!url) return { status: 'no-remote', message: 'Esta carpeta no tiene un remoto «origin»' }
      const remote = parseRemoteUrl(url)
      if (!remote) return { status: 'unsupported', message: 'No se entiende la dirección del remoto «origin»' }
      const { config, error: configError } = await this.d.loadConfig()
      const kind = forgeKindFor(remote.host, config.gitlab.hosts)
      if (!kind && remote.host.includes('gitlab')) {
        const why = configErrorFor(configError, 'gitlab')
        return {
          status: 'unsupported',
          message: `Para usar tu token con ${remote.host}, agrégalo a gitlab.hosts en config.json${why ? `. config.json tiene un error: ${why}` : ''}`
        }
      }
      if (!kind) return { status: 'unsupported', message: 'Solo se admiten remotos de GitHub y de GitLab' }

      if (kind === 'github') {
        const ghBin = this.d.overrides.ghBin ?? (await this.d.tools.which('gh'))
        if (!ghBin) return { status: 'needs-auth', kind, message: 'Instala gh y corre gh auth login para ver los PR' }
        return await githubOverview({ run: this.d.run, ghBin, env }, remote.path, branch)
      }

      const secret = config.gitlab.secret
      const token = await readGitlabToken(this.d.run, this.d.overrides.securityBin ?? SECURITY_BIN, secret, env)
      if (!token) {
        return {
          status: 'needs-auth',
          kind,
          message: `Guarda un token de solo lectura con: termia-secreto guardar ${secret} GITLAB_TOKEN`
        }
      }
      const apiBase = this.d.overrides.gitlabApiBase ?? `https://${remote.host}/api/v4`
      return await gitlabOverview({ fetch: this.d.fetch ?? fetch, apiBase, token }, remote.host, remote.path, branch)
    } catch {
      return { status: 'error', kind: null, message: 'No se pudo consultar el remoto' }
    }
  }
}
