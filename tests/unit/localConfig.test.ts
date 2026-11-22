import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { configErrorFor, EMPTY_CONFIG, fillPort, loadLocalConfig, parseLocalConfig } from '../../src/main/config/localConfig'
import { InvalidInputError } from '../../src/main/validate'

const FULL = {
  servicios: [
    {
      nombre: 'Monitor',
      estado: ['/usr/bin/curl', '-s', 'http://127.0.0.1:9000/'],
      encender: ['mi-monitor', 'start'],
      apagar: ['mi-monitor', 'stop'],
      detalle: ['mi-monitor', 'status']
    }
  ],
  puertos: {
    reenvio: {
      listar: ['node', 'script.mjs', 'list'],
      abrir: ['node', 'script.mjs', 'open', '{puerto}'],
      cerrar: ['node', 'script.mjs', 'close', '{puerto}']
    }
  },
  gitlab: { secreto: 'gitlab-dev', aplicacion: 'abc0123456789def0123' }
}

const svc = (extra: Record<string, unknown>): unknown => ({ servicios: [{ nombre: 'A', ...extra }] })

describe('parseLocalConfig', () => {
  it('convierte los nombres en español a los internos', () => {
    const { config, error } = parseLocalConfig(FULL)
    expect(error).toBeNull()
    expect(config.services).toEqual([
      {
        name: 'Monitor',
        status: ['/usr/bin/curl', '-s', 'http://127.0.0.1:9000/'],
        start: ['mi-monitor', 'start'],
        stop: ['mi-monitor', 'stop'],
        detail: ['mi-monitor', 'status']
      }
    ])
    expect(config.portForward).toEqual({
      list: ['node', 'script.mjs', 'list'],
      open: ['node', 'script.mjs', 'open', '{puerto}'],
      close: ['node', 'script.mjs', 'close', '{puerto}']
    })
    expect(config.gitlab).toEqual({ secret: 'gitlab-dev', appId: 'abc0123456789def0123' })
  })

  it('los comandos omitidos quedan en null', () => {
    const { config, error } = parseLocalConfig(svc({ estado: ['x'] }))
    expect(error).toBeNull()
    expect(config.services[0]).toEqual({ name: 'A', status: ['x'], start: null, stop: null, detail: null })
  })

  it('un objeto vacío da la configuración vacía sin error', () => {
    expect(parseLocalConfig({})).toEqual({ config: EMPTY_CONFIG, error: null })
  })

  it('algo que no es un objeto da error', () => {
    const r = parseLocalConfig([])
    expect(r.config).toEqual(EMPTY_CONFIG)
    expect(r.error).toMatch(/objeto/)
  })

  it.each([
    ['nombre vacío', { nombre: '' }],
    ['nombre largo', { nombre: 'a'.repeat(61) }],
    ['comando que no es lista', { estado: 'curl x' }],
    ['lista vacía', { estado: [] }],
    ['más de 32 argumentos', { estado: Array(33).fill('a') }],
    ['argumento de más de 1000 caracteres', { estado: ['a'.repeat(1001)] }],
    ['carácter de control', { estado: ['a\nb'] }],
    ['ejecutable vacío', { estado: [''] }],
    ['ejecutable vacío con más argumentos', { estado: ['', 'x'] }],
    ['argumento que no es string', { estado: ['a', 3] }]
  ])('descarta un servicio con %s, nombrando el índice', (_n, bad) => {
    const raw = { servicios: [{ nombre: 'Bueno', estado: ['x'] }, { nombre: 'Malo', ...bad }] }
    const { config, error } = parseLocalConfig(raw)
    expect(config.services.map((s) => s.name)).toEqual(['Bueno'])
    expect(error).toMatch(/servicio 2/)
  })

  it('acepta argumentos vacíos que no son el ejecutable', () => {
    const { config, error } = parseLocalConfig({ servicios: [{ nombre: 'S', estado: ['sh', '-T', ''] }] })
    expect(error).toBeNull()
    expect(config.services[0]!.status).toEqual(['sh', '-T', ''])
  })

  it('el nombre vacío conserva el índice base 1 del servicio', () => {
    const { error } = parseLocalConfig({ servicios: [{ nombre: '' }] })
    expect(error).toMatch(/servicio 1/)
  })

  it('admite como mucho 10 servicios y avisa', () => {
    const servicios = Array.from({ length: 12 }, (_, i) => ({ nombre: `S${i}` }))
    const { config, error } = parseLocalConfig({ servicios })
    expect(config.services).toHaveLength(10)
    expect(error).toMatch(/10/)
  })

  it('reenvío: {puerto} solo como argumento completo', () => {
    const r = parseLocalConfig({
      puertos: { reenvio: { listar: ['x'], abrir: ['x', 'p={puerto}'], cerrar: ['x', '{puerto}'] } }
    })
    expect(r.config.portForward).toBeNull()
    expect(r.error).toMatch(/puerto/)
  })

  it('reenvío: abrir y cerrar deben contener {puerto}', () => {
    const r = parseLocalConfig({
      puertos: { reenvio: { listar: ['x'], abrir: ['x', 'open'], cerrar: ['x', '{puerto}'] } }
    })
    expect(r.config.portForward).toBeNull()
    expect(r.error).toMatch(/abrir/)
  })

  it('reenvío: listar no admite {puerto}', () => {
    const r = parseLocalConfig({
      puertos: { reenvio: { listar: ['x', '{puerto}'], abrir: ['x', '{puerto}'], cerrar: ['x', '{puerto}'] } }
    })
    expect(r.config.portForward).toBeNull()
    expect(r.error).not.toBeNull()
  })

  it('servicios: {puerto} no se admite', () => {
    const r = parseLocalConfig(svc({ estado: ['x', '{puerto}'] }))
    expect(r.config.services).toEqual([])
    expect(r.error).not.toBeNull()
  })

  it.each(['GitLab', '-x', 'a b', 'a/b', '', 'a'.repeat(65)])('rechaza el secreto %j', (secreto) => {
    const r = parseLocalConfig({ gitlab: { secreto } })
    expect(r.config.gitlab.secret).toBe('gitlab')
    expect(r.error).toMatch(/secreto/)
  })

  it('rechaza un Application ID que no lo parece', () => {
    for (const aplicacion of ['', 'corto', 'a b c d e f g h i j', 'x'.repeat(129), 'abc0123456789def0123;', 3]) {
      const r = parseLocalConfig({ gitlab: { aplicacion } })
      expect(r.config.gitlab.appId).toBeNull()
      expect(r.error).toMatch(/aplicacion/)
    }
  })
})

describe('loadLocalConfig', () => {
  const dirWith = (text?: string): string => {
    const dir = mkdtempSync(join(tmpdir(), 'termia-config-'))
    if (text !== undefined) writeFileSync(join(dir, 'config.json'), text)
    return dir
  }

  it('sin archivo devuelve la configuración vacía sin error', async () => {
    expect(await loadLocalConfig(dirWith())).toEqual({ config: EMPTY_CONFIG, error: null })
  })

  it('un JSON roto da error y la configuración vacía', async () => {
    expect(await loadLocalConfig(dirWith('{ no'))).toEqual({
      config: EMPTY_CONFIG,
      error: 'config.json no es un JSON válido'
    })
  })

  it('lee y valida el archivo', async () => {
    const r = await loadLocalConfig(dirWith(JSON.stringify(FULL)))
    expect(r.error).toBeNull()
    expect(r.config.services[0]?.name).toBe('Monitor')
  })

  it('un archivo demasiado grande da error', async () => {
    const r = await loadLocalConfig(dirWith(' '.repeat(1_100_000)))
    expect(r.config).toEqual(EMPTY_CONFIG)
    expect(r.error).not.toBeNull()
  })

  it('EMPTY_CONFIG tiene los valores por defecto', () => {
    expect(EMPTY_CONFIG).toEqual({ services: [], portForward: null, gitlab: { secret: 'gitlab', appId: null } })
  })
})

describe('fillPort', () => {
  it('reemplaza {puerto} como argumento completo', () => {
    expect(fillPort(['x', 'open', '{puerto}'], 8080)).toEqual(['x', 'open', '8080'])
  })
  it.each([0, 70000, 1.5, -1, NaN])('rechaza el puerto %s', (p) => {
    expect(() => fillPort(['x', '{puerto}'], p)).toThrow(InvalidInputError)
  })

  describe('configErrorFor', () => {
    const all = 'servicio 2: el nombre tiene caracteres de control; reenvío de puertos: «abrir» debe llevar {puerto}; gitlab: aplicacion debe ser el Application ID de gitlab.com'
    it('separa el error de cada sección', () => {
      expect(configErrorFor(all, 'puertos')).toBe('reenvío de puertos: «abrir» debe llevar {puerto}')
      expect(configErrorFor(all, 'gitlab')).toBe('gitlab: aplicacion debe ser el Application ID de gitlab.com')
    })
    it('los errores generales valen para todas las secciones', () => {
      expect(configErrorFor('config.json no es un JSON válido', 'puertos')).toBe('config.json no es un JSON válido')
      expect(configErrorFor('No se pudo leer config.json', 'gitlab')).toBe('No se pudo leer config.json')
    })
    it('sin error o sin nada de la sección da null', () => {
      expect(configErrorFor(null, 'puertos')).toBeNull()
      expect(configErrorFor('servicio 1: x', 'puertos')).toBeNull()
    })
  })
})
