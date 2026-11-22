import { Menu, nativeImage, Tray } from 'electron'
import { join } from 'node:path'
import { NO_LIMITS, type LimitsSnapshot } from '../../shared/limits'
import type { SystemSnapshot } from '../../shared/system'
import { buildTrayMenu, trayTitle, type TrayActions } from './trayMenu'

// Misma regla que integrationDir: en la app empaquetada, junto al asar; en desarrollo, en resources/.
export function trayIconPath(o: { isPackaged: boolean; appPath: string; resourcesPath: string }): string {
  return join(o.isPackaged ? o.resourcesPath : join(o.appPath, 'resources'), 'tray', 'trayTemplate.png')
}

// El ícono de la barra de menú: porcentaje de Claude como texto y un menú que se
// vuelve a armar cada vez que cambia el sistema o los límites.
export class AppTray {
  private tray: Tray | null = null
  private system: SystemSnapshot | null = null
  private limits: LimitsSnapshot = NO_LIMITS

  constructor(private readonly d: { iconPath: string; actions: TrayActions; now?: () => number }) {}

  start(limits: LimitsSnapshot): void {
    const icon = nativeImage.createFromPath(this.d.iconPath)
    if (icon.isEmpty()) console.warn(`[tray] no encontré el ícono en ${this.d.iconPath}`)
    icon.setTemplateImage(true)
    this.tray = new Tray(icon)
    this.tray.setToolTip('TermIA')
    this.limits = limits
    this.tray.setTitle(trayTitle(limits))
  }

  setSystem(s: SystemSnapshot): void {
    this.system = s
    this.render()
  }

  setLimits(l: LimitsSnapshot): void {
    this.limits = l
    this.render()
  }

  dispose(): void {
    this.tray?.destroy()
    this.tray = null
  }

  private render(): void {
    if (!this.tray || this.tray.isDestroyed() || !this.system) return
    this.tray.setTitle(trayTitle(this.limits))
    const now = this.d.now?.() ?? Date.now()
    this.tray.setContextMenu(Menu.buildFromTemplate(buildTrayMenu({ system: this.system, limits: this.limits, now }, this.d.actions)))
  }
}
