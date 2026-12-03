import { MAX_TAB_NAME, type ClaudeResume, type LayoutReport, type ReportedTab } from '../../../shared/layout'
import type { ConsoleId } from '../../../shared/types'
import { isBusy } from './consoleState'
import type { AppState } from './store'

type LayoutSource = Pick<
  AppState,
  'consoles' | 'editors' | 'tabOrder' | 'activeId' | 'activeEditorId' | 'settingsActive' | 'projectColors' | 'colorOverrides'
>

// La disposición de las pestañas que se le informa al proceso principal para
// reabrirlas (ver shared/layout.ts). Las consolas cuya shell terminó no se
// reabren. `hints` son las sesiones de Claude que se retomaron y siguen en curso;
// `spawnCwds`, la carpeta donde se abrió cada consola, que vale mientras la shell
// no informe la suya (si no, salir justo después de abrir la mandaría a ~).
export function layoutReportOf(
  s: LayoutSource,
  hints: ReadonlyMap<ConsoleId, ClaudeResume>,
  spawnCwds: ReadonlyMap<ConsoleId, string> = new Map()
): LayoutReport {
  const tabs: ReportedTab[] = []
  for (const t of s.tabOrder) {
    if (t.kind === 'settings') {
      tabs.push({ kind: 'settings', active: s.settingsActive })
      continue
    }
    if (t.kind === 'editor') {
      const e = s.editors.find((x) => x.id === t.id)
      // El log de un job no es un archivo: no se guarda para reabrir.
      if (e && !e.log) tabs.push({ kind: 'editor', root: e.root, rel: e.rel, active: !s.settingsActive && s.activeEditorId === e.id })
      continue
    }
    const c = s.consoles.find((x) => x.id === t.id)
    if (!c || c.phase === 'exited') continue
    tabs.push({
      kind: 'console',
      id: c.id,
      cwd: c.cwd ?? spawnCwds.get(c.id) ?? null,
      name: c.manualName === null ? null : Array.from(c.manualName).slice(0, MAX_TAB_NAME).join(''),
      pinned: c.pinned,
      running: isBusy(c),
      resumeHint: hints.get(c.id) ?? null,
      active: !s.settingsActive && s.activeEditorId === null && s.activeId === c.id
    })
  }
  // Solo los automáticos: los elegidos a mano ya se guardan en colors.json, y si
  // volvieran como automáticos, «Color automático» dejaría el elegido.
  const colors: LayoutReport['colors'] = {}
  for (const [root, color] of Object.entries(s.projectColors)) if (!s.colorOverrides[root]) colors[root] = color
  return { tabs, colors }
}
