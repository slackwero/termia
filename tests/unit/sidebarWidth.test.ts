import { describe, expect, it } from 'vitest'
import {
  SIDEBAR_DEFAULT,
  SIDEBAR_MAX,
  SIDEBAR_MIN,
  clampSidebarWidth,
  readSidebarWidth,
  saveSidebarWidth
} from '../../src/renderer/src/state/sidebarWidth'

const memory = (initial: Record<string, string> = {}) => {
  const data: Record<string, string> = { ...initial }
  return {
    data,
    getItem: (k: string): string | null => data[k] ?? null,
    setItem: (k: string, v: string) => {
      data[k] = v
    }
  }
}

const broken = {
  getItem: (): string | null => {
    throw new Error('sin almacenamiento')
  },
  setItem: (): void => {
    throw new Error('sin almacenamiento')
  }
}

describe('clampSidebarWidth', () => {
  it('respeta el mínimo y el máximo con una ventana ancha', () => {
    expect(clampSidebarWidth(100, 1600)).toBe(SIDEBAR_MIN)
    expect(clampSidebarWidth(5000, 1600)).toBe(SIDEBAR_MAX)
    expect(clampSidebarWidth(400.6, 1600)).toBe(401)
  })

  it('con una ventana angosta deja lugar a la consola', () => {
    // 900 de ventana: 48 de la barra de actividad y 360 para la consola.
    expect(clampSidebarWidth(600, 900)).toBe(492)
  })

  it('nunca baja del mínimo, aunque la ventana sea muy chica', () => {
    expect(clampSidebarWidth(400, 500)).toBe(SIDEBAR_MIN)
  })

  it('un valor que no es número vuelve al ancho inicial', () => {
    expect(clampSidebarWidth(Number.NaN, 1600)).toBe(SIDEBAR_DEFAULT)
  })
})

describe('ancho guardado', () => {
  it('sin nada guardado, o con algo inválido, usa el ancho inicial', () => {
    expect(readSidebarWidth(memory())).toBe(SIDEBAR_DEFAULT)
    expect(readSidebarWidth(memory({ 'termia.sidebarWidth': 'ancho' }))).toBe(SIDEBAR_DEFAULT)
    expect(readSidebarWidth(memory({ 'termia.sidebarWidth': '99999' }))).toBe(SIDEBAR_DEFAULT)
    expect(readSidebarWidth(memory({ 'termia.sidebarWidth': '10' }))).toBe(SIDEBAR_DEFAULT)
  })

  it('guarda y lee el ancho', () => {
    const storage = memory()
    saveSidebarWidth(storage, 412)
    expect(storage.data['termia.sidebarWidth']).toBe('412')
    expect(readSidebarWidth(storage)).toBe(412)
  })

  it('si el almacenamiento falla, no rompe', () => {
    expect(readSidebarWidth(broken)).toBe(SIDEBAR_DEFAULT)
    expect(() => saveSidebarWidth(broken, 300)).not.toThrow()
  })
})
