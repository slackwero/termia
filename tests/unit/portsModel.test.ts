import { describe, expect, it } from 'vitest'
import {
  firstUrl,
  groupPorts,
  listenStatus,
  openWarning,
  readStamp,
  summary
} from '../../src/renderer/src/components/ports/portsModel'
import type { ListeningPort, RouterResult, RouterRule } from '../../src/shared/ports'

function port(p: Partial<ListeningPort> & { port: number }): ListeningPort {
  return {
    pid: 1,
    process: 'x',
    addresses: ['*'],
    exposure: 'all',
    consoleId: null,
    group: 'app',
    label: 'x',
    container: null,
    action: 'terminar',
    ...p
  }
}

function rule(r: Partial<RouterRule>): RouterRule {
  return {
    active: true,
    proto: 'TCP',
    external: '5173',
    target: '192.0.2.5:5173',
    name: 'dev-5173',
    protected: false,
    externalPort: 5173,
    toThisMac: true,
    internalPort: 5173,
    ...r
  }
}

describe('groupPorts', () => {
  it('reparte los puertos en sus tres secciones, en orden', () => {
    const g = groupPorts([
      port({ port: 1, group: 'tuyo' }),
      port({ port: 2, group: 'sistema' }),
      port({ port: 3, group: 'app' }),
      port({ port: 4, group: 'tuyo' })
    ])
    expect(g.tuyo.map((p) => p.port)).toEqual([1, 4])
    expect(g.app.map((p) => p.port)).toEqual([3])
    expect(g.sistema.map((p) => p.port)).toEqual([2])
  })
})

describe('summary', () => {
  it('junta los nombres únicos y cuenta los repetidos', () => {
    const ports = ['adb', 'Warp', 'Claude Code', 'Claude Code'].map((label, i) => port({ port: i + 1, label }))
    expect(summary(ports)).toBe('adb · Warp · Claude Code ×2')
    expect(summary([])).toBe('')
  })
})

describe('listenStatus', () => {
  it('dice si algo escucha en el puerto interno de una regla hacia esta Mac', () => {
    expect(listenStatus(rule({}), [port({ port: 5173, exposure: 'all' })])).toBe('escucha')
    expect(listenStatus(rule({}), [port({ port: 5173, exposure: 'local', addresses: ['127.0.0.1'] })])).toBe('solo-local')
    expect(listenStatus(rule({}), [port({ port: 3000 })])).toBe('nada')
  })

  it('no dice nada de reglas hacia otro equipo o con destino de rango', () => {
    expect(listenStatus(rule({ toThisMac: false }), [port({ port: 5173 })])).toBeNull()
    expect(listenStatus(rule({ internalPort: null, target: '192.0.2.5:8000:8010' }), [port({ port: 8000 })])).toBeNull()
  })
})

describe('openWarning', () => {
  it('dice qué escucha en el puerto antes de exponerlo', () => {
    expect(openWarning(8080, [port({ port: 8080, label: 'web' })])).toBe('Ahí escucha web.')
    expect(openWarning(9000, [])).toBe('Ahora nada escucha en el puerto 9000: desde afuera no va a responder.')
    expect(openWarning(5173, [port({ port: 5173, label: 'vite', exposure: 'local', addresses: ['127.0.0.1'] })])).toBe(
      'vite escucha solo en esta Mac: el router no le va a llegar sin un relé.'
    )
  })
})

describe('firstUrl', () => {
  it('saca la primera URL de la salida del comando', () => {
    expect(firstUrl('Regla creada\nURL pública: http://192.0.2.200:5173\nok')).toBe('http://192.0.2.200:5173')
    expect(firstUrl('puerto abierto')).toBeNull()
  })
})

describe('readStamp', () => {
  const result = (r: Partial<RouterResult>): RouterResult => ({
    ok: true,
    rules: [],
    other: [],
    output: '',
    actionOutput: null,
    error: null,
    readAt: 1000,
    ...r
  })

  it('dice cuándo se leyeron las reglas solo si la lectura salió bien', () => {
    expect(readStamp(result({}), false, 1000)).toBe('Reglas leídas hace un momento')
  })

  it('no dice nada si la lectura falló, si se está leyendo, si no hay resultado o no hay hora', () => {
    expect(readStamp(result({ ok: false, rules: null, error: 'no se pudo' }), false, 1000)).toBeNull()
    expect(readStamp(result({}), true, 1000)).toBeNull()
    expect(readStamp(null, false, 1000)).toBeNull()
    expect(readStamp(result({ readAt: null }), false, 1000)).toBeNull()
  })

  it('una acción fallida con las reglas releídas bien sí conserva la hora de lectura', () => {
    expect(readStamp(result({ ok: false, error: 'el router rechazó la regla' }), false, 1000)).toBe('Reglas leídas hace un momento')
  })
})
