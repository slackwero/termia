import { describe, expect, it } from 'vitest'
import {
  SIDEBAR_DEFAULT,
  SIDEBAR_MAX,
  SIDEBAR_MIN,
  TOOLS_DEFAULT,
  TOOLS_MAX,
  TOOLS_MIN,
  clampPaneWidths,
  clampSidebarWidth,
  maxPaneWidth,
  readSidebarWidth,
  readToolsWidth,
  saveSidebarWidth,
  saveToolsWidth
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

describe('clampPaneWidths', () => {
  it('con lugar de sobra no toca nada', () => {
    expect(clampPaneWidths(280, 320, 1600)).toEqual({ sidebar: 280, panel: 320 })
  })

  it('el panel cede primero para que la consola conserve 360', () => {
    // 1100 de ventana: 48 de la barra de actividad y 360 de consola dejan 692.
    // Barra 280 y panel 640 suman 920: al panel le sobran 228.
    expect(clampPaneWidths(280, 640, 1100)).toEqual({ sidebar: 280, panel: 412 })
  })

  it('con la ventana muy angosta el panel baja a 240 y la barra a 220', () => {
    // 700 de ventana dejan 292 para los dos. Ni así caben 240 + 220 sin pasarse
    // de lo que sobra, y la consola queda por debajo de 360: no hay otra forma.
    expect(clampPaneWidths(280, 640, 700)).toEqual({ sidebar: 220, panel: 240 })
  })

  it('la barra cede solo después de que el panel llegó a su mínimo', () => {
    // 1000 de ventana dejan 592: el panel baja a 240 y la barra a 352.
    expect(clampPaneWidths(400, 400, 1000)).toEqual({ sidebar: 352, panel: 240 })
  })

  it('un panel oculto (null) no ocupa lugar', () => {
    expect(clampPaneWidths(640, null, 800)).toEqual({ sidebar: 392, panel: null })
    expect(clampPaneWidths(null, 640, 800)).toEqual({ sidebar: null, panel: 392 })
    expect(clampPaneWidths(null, null, 800)).toEqual({ sidebar: null, panel: null })
  })

  it('un ancho fuera de rango vuelve al rango', () => {
    expect(clampPaneWidths(10, 9999, 3000)).toEqual({ sidebar: SIDEBAR_MIN, panel: TOOLS_MAX })
  })
})

describe('ancho guardado del panel de herramientas', () => {
  it('sin nada guardado, o con algo inválido, usa el ancho inicial', () => {
    expect(TOOLS_DEFAULT).toBe(320)
    expect(TOOLS_MIN).toBe(240)
    expect(readToolsWidth(memory())).toBe(TOOLS_DEFAULT)
    expect(readToolsWidth(memory({ 'termia.toolsWidth': '100' }))).toBe(TOOLS_DEFAULT)
    expect(readToolsWidth(memory({ 'termia.toolsWidth': '9999' }))).toBe(TOOLS_DEFAULT)
    expect(readToolsWidth(broken)).toBe(TOOLS_DEFAULT)
  })

  it('guarda y lee el ancho con su propia clave', () => {
    const storage = memory()
    saveToolsWidth(storage, 400)
    expect(storage.data['termia.toolsWidth']).toBe('400')
    expect(readToolsWidth(storage)).toBe(400)
    expect(() => saveToolsWidth(broken, 300)).not.toThrow()
  })
})

describe('maxPaneWidth', () => {
  it('sin el otro a la vista, solo manda la ventana y el máximo propio', () => {
    expect(maxPaneWidth('sidebar', null, 1600)).toBe(SIDEBAR_MAX)
    expect(maxPaneWidth('panel', null, 1000)).toBe(592)
  })

  it('la barra lateral deja al panel su mínimo y el panel respeta la barra elegida', () => {
    expect(maxPaneWidth('sidebar', 320, 1000)).toBe(352)
    expect(maxPaneWidth('panel', 280, 1000)).toBe(312)
  })

  it('con la ventana muy chica nunca baja del mínimo', () => {
    expect(maxPaneWidth('sidebar', 320, 600)).toBe(SIDEBAR_MIN)
    expect(maxPaneWidth('panel', 280, 600)).toBe(TOOLS_MIN)
  })

  it('el máximo pedido siempre se muestra completo', () => {
    const s = maxPaneWidth('sidebar', 320, 1000)
    expect(clampPaneWidths(s, 320, 1000).sidebar).toBe(s)
    const p = maxPaneWidth('panel', 280, 1000)
    expect(clampPaneWidths(280, p, 1000).panel).toBe(p)
  })
})
