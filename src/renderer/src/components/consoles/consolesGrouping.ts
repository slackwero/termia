import type { ConsoleState } from '../../state/consoleState'

export interface ConsoleGroup {
  key: string
  name: string
  root: string | null
  consoles: ConsoleState[]
}

// Agrupa las consolas por proyecto, en orden de primera aparición. Las fijadas
// van primero, bajo «Fijadas», y las que no tienen proyecto al final, bajo «Sin
// proyecto».
export function groupConsolesByProject(consoles: ConsoleState[]): ConsoleGroup[] {
  const groups = new Map<string, ConsoleGroup>()
  const pinned: ConsoleState[] = []
  const orphans: ConsoleState[] = []
  for (const c of consoles) {
    if (c.pinned) {
      pinned.push(c)
      continue
    }
    if (!c.project) {
      orphans.push(c)
      continue
    }
    const existing = groups.get(c.project.root)
    if (existing) existing.consoles.push(c)
    else groups.set(c.project.root, { key: c.project.root, name: c.project.name, root: c.project.root, consoles: [c] })
  }
  const out = [...groups.values()]
  if (pinned.length > 0) out.unshift({ key: 'pinned', name: 'Fijadas', root: null, consoles: pinned })
  if (orphans.length > 0) out.push({ key: '', name: 'Sin proyecto', root: null, consoles: orphans })
  return out
}
