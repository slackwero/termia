import { join } from 'node:path'
import type { RepoOrigin } from '../../shared/gitlab'
import type { ClaudeResume } from '../../shared/layout'
import { encodeProjectDir } from '../claude/sessions'
import type { FollowStore } from './FollowStore'
import type { LocalRepo, LocalRepos } from './localRepos'
import { extractRefs, type TranscriptRefs, type TranscriptTail } from './transcriptRefs'

export const AUTO_WINDOW_MS = 12 * 60 * 60_000

export interface LinkedRepo {
  // una ruta de proyecto (`g/p`) o un número en texto, que se resuelve después
  ref: string
  origin: RepoOrigin
  clone: string | null
  branch: string | null
  lastActive: number
  // un seguido a mano cuyo clon ya no resuelve a un repo de gitlab.com
  missing: boolean
}

export interface LinkedGroup {
  folder: string
  consoleIds: string[]
  own: LocalRepo | null
  repos: LinkedRepo[]
}

interface Deps {
  // consoleId → carpeta actual de su shell
  consoles: () => Promise<Map<string, string>>
  // consoleId → sesión de Claude viva en esa consola
  sessions: () => Promise<Map<string, ClaudeResume>>
  repos: Pick<LocalRepos, 'resolve'>
  tail: Pick<TranscriptTail, 'read' | 'forget'>
  // las conversaciones de los subagentes de una sesión que cambiaron desde `since`
  subagents: (sessionFile: string, since: number) => Promise<string[]>
  follows: Pick<FollowStore, 'followed' | 'hidden'>
  projectsDir: string
  home: string
  now?: () => number
}

// Qué repos van con cada consola abierta: el de su carpeta, los que el usuario
// sigue a mano y los que Claude tocó en esa consola en las últimas 12 horas.
// Las sesiones vistas y sus referencias viven solo en memoria.
export class ConsoleLinks {
  private readonly now: () => number
  // consoleId → conversaciones vistas en esta apertura (ruta → carpeta de la sesión)
  private readonly seen = new Map<string, Map<string, string>>()
  // conversación → referencias acumuladas (las suyas y las de sus subagentes)
  private readonly refs = new Map<string, TranscriptRefs>()
  // conversación → las de sus subagentes que ya se leyeron
  private readonly subs = new Map<string, Set<string>>()
  // ruta local → raíz de su repo (o null): la raíz de una ruta casi nunca cambia,
  // así que cada ruta se resuelve una sola vez y después solo se refresca su raíz.
  private readonly roots = new Map<string, string | null>()

  constructor(private readonly d: Deps) {
    this.now = d.now ?? Date.now
  }

  async groups(): Promise<LinkedGroup[]> {
    const now = this.now()
    const since = now - AUTO_WINDOW_MS
    const cwds = await this.d.consoles()
    const live = await this.d.sessions().catch(() => new Map<string, ClaudeResume>())
    for (const [id, s] of live) {
      if (!cwds.has(id)) continue
      const file = join(this.d.projectsDir, encodeProjectDir(s.cwd), `${s.sessionId}.jsonl`)
      let mine = this.seen.get(id)
      if (!mine) this.seen.set(id, (mine = new Map()))
      mine.set(file, s.cwd)
    }
    for (const id of [...this.seen.keys()]) if (!cwds.has(id)) this.seen.delete(id)
    const inUse = new Map<string, string>()
    for (const files of this.seen.values()) for (const [f, cwd] of files) inUse.set(f, cwd)
    for (const f of [...this.refs.keys()]) {
      if (!inUse.has(f)) {
        this.refs.delete(f)
        this.d.tail.forget(f)
        for (const sub of this.subs.get(f) ?? []) this.d.tail.forget(sub)
        this.subs.delete(f)
      }
    }
    for (const [f, cwd] of inUse) await this.update(f, cwd, since)

    const groups = new Map<string, LinkedGroup>()
    for (const [id, cwd] of cwds) {
      const own = await this.d.repos.resolve(cwd)
      const folder = own?.root ?? cwd
      let g = groups.get(folder)
      if (!g) groups.set(folder, (g = { folder, consoleIds: [], own, repos: [] }))
      g.consoleIds.push(id)
    }
    for (const g of groups.values()) g.repos = await this.reposOf(g, now)
    return [...groups.values()]
  }

  // La carpeta del grupo de una consola: la raíz de su repo, o su carpeta si no
  // está en un repo. null si la consola ya no está abierta.
  async folderOf(consoleId: string): Promise<string | null> {
    const cwd = (await this.d.consoles()).get(consoleId)
    if (cwd === undefined) return null
    return (await this.d.repos.resolve(cwd))?.root ?? cwd
  }

  private async rootOf(path: string): Promise<string | null> {
    if (this.roots.has(path)) return this.roots.get(path)!
    const root = (await this.d.repos.resolve(path))?.root ?? null
    this.roots.set(path, root)
    while (this.roots.size > 5000) this.roots.delete(this.roots.keys().next().value!)
    return root
  }

  // Lo nuevo de una conversación y de las de sus subagentes, que Claude Code
  // guarda aparte: lo que hace un subagente también cuenta para la consola.
  private async update(file: string, sessionCwd: string, since: number): Promise<void> {
    let known = this.subs.get(file)
    if (!known) this.subs.set(file, (known = new Set()))
    const subs = await this.d.subagents(file, since).catch(() => [])
    for (const sub of subs) known.add(sub)
    const acc = this.refs.get(file) ?? { projects: new Map(), paths: new Map() }
    for (const f of [file, ...subs]) {
      const fresh = extractRefs(await this.d.tail.read(f), { since, sessionCwd, home: this.d.home })
      for (const kind of ['projects', 'paths'] as const) for (const [k, t] of fresh[kind]) if ((acc[kind].get(k) ?? -Infinity) < t) acc[kind].set(k, t)
    }
    for (const kind of ['projects', 'paths'] as const) for (const [k, t] of acc[kind]) if (t < since) acc[kind].delete(k)
    this.refs.set(file, acc)
  }

  private async reposOf(g: LinkedGroup, now: number): Promise<LinkedRepo[]> {
    const out: LinkedRepo[] = []
    const taken = new Set<string>()
    if (g.own?.project) {
      out.push({ ref: g.own.project, origin: 'folder', clone: g.own.root, branch: g.own.branch, lastActive: now, missing: false })
      taken.add(g.own.project)
    }
    for (const f of this.d.follows.followed(g.folder)) {
      if (taken.has(f.project)) continue
      const r = await this.d.repos.resolve(f.clone)
      if (r?.project) {
        if (taken.has(r.project)) continue
        out.push({ ref: r.project, origin: 'manual', clone: r.root, branch: r.branch, lastActive: now, missing: false })
        taken.add(r.project)
      } else {
        out.push({ ref: f.project, origin: 'manual', clone: f.clone, branch: null, lastActive: 0, missing: true })
        taken.add(f.project)
      }
    }
    const hidden = this.d.follows.hidden(g.folder)
    const auto = new Map<string, LinkedRepo>()
    const add = (ref: string, when: number, clone: string | null, branch: string | null): void => {
      if (taken.has(ref) || hidden.has(ref)) return
      const prev = auto.get(ref)
      if (prev && prev.lastActive >= when) {
        if (!prev.clone && clone) auto.set(ref, { ...prev, clone, branch })
        return
      }
      auto.set(ref, { ref, origin: 'claude', clone: clone ?? prev?.clone ?? null, branch: clone ? branch : (prev?.branch ?? null), lastActive: when, missing: false })
    }
    const files = new Set<string>()
    for (const id of g.consoleIds) for (const f of this.seen.get(id)?.keys() ?? []) files.add(f)
    for (const f of files) {
      const refs = this.refs.get(f)
      if (!refs) continue
      for (const [ref, when] of refs.projects) add(ref, when, null, null)
      // La hora más reciente de cada raíz, y cada raíz se lee una vez por vuelta.
      const byRoot = new Map<string, number>()
      for (const [path, when] of refs.paths) {
        const root = await this.rootOf(path)
        if (root !== null && (byRoot.get(root) ?? -Infinity) < when) byRoot.set(root, when)
      }
      for (const [root, when] of byRoot) {
        const r = await this.d.repos.resolve(root)
        if (r?.project) add(r.project, when, r.root, r.branch)
      }
    }
    return [...out, ...[...auto.values()].sort((a, b) => b.lastActive - a.lastActive)]
  }
}
