import type { MenuItemConstructorOptions } from 'electron'
import { formatAge, type LimitsSnapshot } from '../../shared/limits'
import type { ServiceAction, ServiceState, SystemSnapshot } from '../../shared/system'

export interface TrayActions {
  toggleAwake(): void
  service(index: number, action: ServiceAction): void
  open(): void
  quit(): void
}

const STATE_LABEL: Record<ServiceState, string> = { on: 'encendido', off: 'apagado', unknown: 'sin estado' }

// El texto que acompaña al ícono: el porcentaje de la ventana de 5 h.
export function trayTitle(limits: LimitsSnapshot): string {
  return limits.fiveHour === null ? '' : `${Math.round(limits.fiveHour)} %`
}

function limitsLabel(l: LimitsSnapshot): string {
  if (l.fiveHour === null && l.sevenDay === null) return 'Claude: sin dato'
  const parts: string[] = []
  if (l.fiveHour !== null) parts.push(`5 h ${Math.round(l.fiveHour)} %`)
  if (l.sevenDay !== null) parts.push(`7 días ${Math.round(l.sevenDay)} %`)
  return `Claude: ${parts.join(' · ')}`
}

// Arma el menú del ícono con lo que muestra la app; no toca Electron salvo por sus tipos.
export function buildTrayMenu(
  s: { system: SystemSnapshot; limits: LimitsSnapshot; now: number },
  actions: TrayActions
): MenuItemConstructorOptions[] {
  const others = s.system.holders.filter((h) => !h.own).length
  // La antigüedad del dato va como subtítulo del ítem de límites.
  const items: MenuItemConstructorOptions[] = [
    { label: limitsLabel(s.limits), sublabel: s.limits.updatedAt === null ? undefined : formatAge(s.limits.updatedAt, s.now), enabled: false }
  ]
  items.push(
    { label: 'Mantener la Mac despierta', type: 'checkbox', checked: s.system.awake, click: () => actions.toggleAwake() },
    { label: `Otros la mantienen despierta: ${others}`, enabled: false }
  )
  if (s.system.services.length > 0) {
    items.push({ type: 'separator' })
    for (const svc of s.system.services) {
      const submenu: MenuItemConstructorOptions[] = []
      if (svc.canStart) submenu.push({ label: 'Encender', enabled: !svc.busy, click: () => actions.service(svc.index, 'start') })
      if (svc.canStop) submenu.push({ label: 'Apagar', enabled: !svc.busy, click: () => actions.service(svc.index, 'stop') })
      items.push({ label: `${svc.name}: ${STATE_LABEL[svc.state]}`, submenu: submenu.length > 0 ? submenu : [{ label: 'Sin acciones', enabled: false }] })
    }
  }
  items.push(
    { type: 'separator' },
    { label: 'Abrir TermIA', click: () => actions.open() },
    { label: 'Salir de TermIA', click: () => actions.quit() }
  )
  return items
}
