import { join } from 'node:path'
import type { ClaudeResume, LayoutReport, PlannedTab, RestorePlan, SavedLayout, SavedTab } from '../../shared/layout'
import type { ConsoleId } from '../../shared/types'

// La foto que se guarda: lo que informó la interfaz, con la sesión de Claude de
// cada consola (la encontrada o, si no, la que la interfaz retomó y sigue en
// curso). Sin retomar Claude, ninguna consola lleva sesión.
export function photoOf(r: LayoutReport, sessions: ReadonlyMap<ConsoleId, ClaudeResume>, resume: boolean): SavedLayout {
  const tabs: SavedTab[] = r.tabs.map((t) => {
    if (t.kind !== 'console') return { ...t }
    const claude = resume ? (sessions.get(t.id) ?? t.resumeHint) : null
    return {
      kind: 'console',
      cwd: t.cwd,
      name: t.name,
      pinned: t.pinned,
      claude: claude ? { sessionId: claude.sessionId, cwd: claude.cwd } : null,
      active: t.active
    }
  })
  return { tabs, colors: { ...r.colors } }
}

// Las carpetas y los archivos de la foto que hay que comprobar antes de restaurar.
export function pathsToCheck(saved: SavedLayout, resume: boolean): { dirs: string[]; files: string[] } {
  const dirs = new Set<string>()
  const files = new Set<string>()
  for (const t of saved.tabs) {
    if (t.kind === 'console') {
      if (t.cwd) dirs.add(t.cwd)
      if (resume && t.claude) dirs.add(t.claude.cwd)
    } else if (t.kind === 'editor') files.add(join(t.root, t.rel))
  }
  return { dirs: [...dirs], files: [...files] }
}

function plannedConsole(t: Extract<SavedTab, { kind: 'console' }>, resume: boolean, home: string, dirs: ReadonlySet<string>): PlannedTab {
  const claude = resume ? t.claude : null
  const base = { kind: 'console' as const, name: t.name, pinned: t.pinned, active: t.active }
  // Claude se retoma en la carpeta de su sesión: ahí lo busca `claude --resume`.
  if (claude && dirs.has(claude.cwd)) return { ...base, cwd: claude.cwd, resume: claude.sessionId, missing: null }
  if (t.cwd && dirs.has(t.cwd)) return { ...base, cwd: t.cwd, resume: null, missing: claude ? claude.cwd : null }
  return { ...base, cwd: home, resume: null, missing: claude?.cwd ?? t.cwd ?? null }
}

// Lo que la interfaz restaura, con las carpetas y archivos que existen. Si se
// descartó la pestaña activa, queda activa la que ocupa su lugar. null si no
// queda nada que reabrir.
export function planRestore(
  saved: SavedLayout,
  o: { resume: boolean; home: string },
  existing: { dirs: ReadonlySet<string>; files: ReadonlySet<string> }
): RestorePlan | null {
  const tabs: PlannedTab[] = []
  let activeLost = false
  let activeSet = false
  for (const t of saved.tabs) {
    let planned: PlannedTab | null
    if (t.kind === 'console') planned = plannedConsole(t, o.resume, o.home, existing.dirs)
    else if (t.kind === 'editor') planned = existing.files.has(join(t.root, t.rel)) ? { ...t } : null
    else planned = { ...t }
    if (!planned) {
      if (t.active) activeLost = true
      continue
    }
    if (activeLost && !activeSet) planned.active = true
    if (planned.active) activeSet = true
    tabs.push(planned)
  }
  if (tabs.length === 0) return null
  const last = tabs[tabs.length - 1]
  if (activeLost && !activeSet && last) last.active = true
  return { tabs, colors: { ...saved.colors } }
}
