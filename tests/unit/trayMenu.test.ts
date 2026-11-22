import { describe, expect, it, vi } from 'vitest'
import { buildTrayMenu, trayTitle } from '../../src/main/tray/trayMenu'
import { NO_LIMITS, type LimitsSnapshot } from '../../src/shared/limits'
import type { ServiceStatus, SystemSnapshot } from '../../src/shared/system'

const NOW = 1_000_000_000_000
const limits: LimitsSnapshot = { ...NO_LIMITS, fiveHour: 42, sevenDay: 18, updatedAt: NOW - 120_000 }

function service(over: Partial<ServiceStatus> = {}): ServiceStatus {
  return { index: 0, name: 'Falso', state: 'off', busy: false, lastError: null, detail: null, canStart: true, canStop: true, canDetail: false, ...over }
}
function system(over: Partial<SystemSnapshot> = {}): SystemSnapshot {
  return { awake: false, holders: [], services: [], configError: null, dataDir: '/datos', ...over }
}
function actions() {
  return { toggleAwake: vi.fn(), service: vi.fn(), open: vi.fn(), quit: vi.fn() }
}
const holder = (pid: number, own: boolean) => ({ pid, process: 'caffeinate', kinds: [], since: null, parent: null, orphan: false, own })

describe('trayTitle', () => {
  it('muestra el porcentaje de la ventana de 5 h', () => {
    expect(trayTitle(limits)).toBe('42 %')
  })
  it('queda vacío sin dato', () => {
    expect(trayTitle(NO_LIMITS)).toBe('')
  })
})

describe('buildTrayMenu', () => {
  it('abre con los límites, deshabilitados', () => {
    const m = buildTrayMenu({ system: system(), limits, now: NOW }, actions())
    expect(m[0]).toMatchObject({ label: 'Claude: 5 h 42 % · 7 días 18 %', enabled: false })
  })
  it('la antigüedad del dato va de subtítulo solo si hay dato', () => {
    const con = buildTrayMenu({ system: system(), limits, now: NOW }, actions())
    expect(con[0]!.sublabel).toBe('dato de hace 2 min')
    const sin = buildTrayMenu({ system: system(), limits: NO_LIMITS, now: NOW }, actions())
    expect(sin[0]!.sublabel).toBeUndefined()
  })
  it('sin datos dice «sin dato»', () => {
    const m = buildTrayMenu({ system: system(), limits: NO_LIMITS, now: NOW }, actions())
    expect(m[0]).toMatchObject({ label: 'Claude: sin dato', enabled: false })
  })
  it('sigue el interruptor de la Mac despierta, que llama a toggleAwake', () => {
    const a = actions()
    const m = buildTrayMenu({ system: system({ awake: true }), limits, now: NOW }, a)
    const item = m.find((i) => i.label === 'Mantener la Mac despierta')!
    expect(item).toMatchObject({ type: 'checkbox', checked: true })
    ;(item.click as () => void)()
    expect(a.toggleAwake).toHaveBeenCalled()
  })
  it('cuenta solo los que no son de TermIA', () => {
    const s = system({ holders: [holder(1, false), holder(2, false), holder(3, true)] })
    const m = buildTrayMenu({ system: s, limits, now: NOW }, actions())
    expect(m.find((i) => String(i.label).startsWith('Otros'))).toMatchObject({ label: 'Otros la mantienen despierta: 2', enabled: false })
  })
  it('cada servicio es un submenú con su estado y sus acciones', () => {
    const a = actions()
    const s = system({
      services: [
        service({ index: 0, name: 'Falso', state: 'on' }),
        service({ index: 1, name: 'Otro', state: 'unknown', canStop: false }),
        service({ index: 2, name: 'Ocupado', state: 'off', busy: true })
      ]
    })
    const m = buildTrayMenu({ system: s, limits, now: NOW }, a)
    const on = m.find((i) => i.label === 'Falso: encendido')!
    const sub = on.submenu as Array<{ label: string; enabled?: boolean; click?: () => void }>
    expect(sub.map((i) => i.label)).toEqual(['Encender', 'Apagar'])
    sub[1]!.click!()
    expect(a.service).toHaveBeenCalledWith(0, 'stop')
    const unknown = m.find((i) => i.label === 'Otro: sin estado')!
    expect((unknown.submenu as Array<{ label: string }>).map((i) => i.label)).toEqual(['Encender'])
    const busy = m.find((i) => i.label === 'Ocupado: apagado')!
    expect((busy.submenu as Array<{ enabled?: boolean }>).every((i) => i.enabled === false)).toBe(true)
  })
  it('termina con Abrir y Salir', () => {
    const a = actions()
    const m = buildTrayMenu({ system: system(), limits, now: NOW }, a)
    expect(m.at(-2)).toMatchObject({ label: 'Abrir TermIA' })
    expect(m.at(-1)).toMatchObject({ label: 'Salir de TermIA' })
    ;(m.at(-1)!.click as () => void)()
    expect(a.quit).toHaveBeenCalled()
  })
})
