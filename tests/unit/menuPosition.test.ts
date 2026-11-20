import { describe, expect, it } from 'vitest'
import { clampMenuPosition } from '../../src/renderer/src/components/routes/menuPosition'

const base = { width: 220, height: 200, viewportWidth: 800, viewportHeight: 600 }

describe('clampMenuPosition', () => {
  it('si cabe, queda donde se hizo clic', () => {
    expect(clampMenuPosition({ ...base, x: 100, y: 100 })).toEqual({ left: 100, top: 100 })
  })
  it('cerca del borde derecho se corre hacia la izquierda', () => {
    expect(clampMenuPosition({ ...base, x: 750, y: 100 })).toEqual({ left: 572, top: 100 })
  })
  it('cerca del borde inferior sube', () => {
    expect(clampMenuPosition({ ...base, x: 100, y: 580 })).toEqual({ left: 100, top: 392 })
  })
  it('en una ventana más chica que el menú, se pega al margen', () => {
    expect(clampMenuPosition({ ...base, x: 50, y: 50, viewportWidth: 150, viewportHeight: 100 })).toEqual({
      left: 8,
      top: 8
    })
  })
})
