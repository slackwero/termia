import { beforeEach, describe, expect, it, vi } from 'vitest'

// El registro de editores no toca el DOM: aquí la vista de CodeMirror es un
// objeto falso con lo que el registro usa de ella (focus).

type Registry = typeof import('../../src/renderer/src/editor/registry')
let registry: Registry

const FORMAT = { eol: 'lf', finalNewline: true, bom: false } as const
const HASH = 'a'.repeat(64)

function fakeView() {
  return { focus: vi.fn() } as unknown as Parameters<Registry['registerEditor']>[1]['view'] & { focus: ReturnType<typeof vi.fn> }
}

beforeEach(async () => {
  vi.resetModules()
  registry = await import('../../src/renderer/src/editor/registry')
})

describe('registro de editores', () => {
  it('getEditor devuelve la vista, el formato, el hash del disco y keepMine; al soltarlo desaparece', () => {
    const view = fakeView()
    const off = registry.registerEditor('editor-1', { view, format: FORMAT, diskHash: HASH, keepMine: false }, async () => true)
    expect(registry.getEditor('editor-1')).toEqual({ view, format: FORMAT, diskHash: HASH, keepMine: false })
    off()
    expect(registry.getEditor('editor-1')).toBeUndefined()
  })

  it('focusEditor enfoca un editor cargado y, si todavía carga, lo enfoca al registrarse', () => {
    const cargado = fakeView()
    registry.registerEditor('editor-1', { view: cargado, format: FORMAT, diskHash: HASH, keepMine: false }, async () => true)
    registry.focusEditor('editor-1')
    expect(cargado.focus).toHaveBeenCalledTimes(1)

    registry.focusEditor('editor-2')
    const tarde = fakeView()
    registry.registerEditor('editor-2', { view: tarde, format: FORMAT, diskHash: HASH, keepMine: false }, async () => true)
    expect(tarde.focus).toHaveBeenCalledTimes(1)
  })

  it('saveEditor sin editor cargado no guarda', async () => {
    await expect(registry.saveEditor('editor-9')).resolves.toBe(false)
  })

  it('dos guardados del mismo editor no se pisan: el segundo espera al primero', async () => {
    const order: string[] = []
    let finishFirst: (ok: boolean) => void = () => {}
    let calls = 0
    const save = vi.fn(() => {
      const n = ++calls
      order.push(`empieza ${n}`)
      if (n === 1) {
        return new Promise<boolean>((r) => {
          finishFirst = (ok) => {
            order.push('termina 1')
            r(ok)
          }
        })
      }
      order.push(`termina ${n}`)
      return Promise.resolve(true)
    })
    registry.registerEditor('editor-1', { view: fakeView(), format: FORMAT, diskHash: HASH, keepMine: false }, save)
    const first = registry.saveEditor('editor-1')
    const second = registry.saveEditor('editor-1')
    await Promise.resolve()
    expect(order).toEqual(['empieza 1'])
    finishFirst(true)
    await expect(first).resolves.toBe(true)
    await expect(second).resolves.toBe(true)
    expect(order).toEqual(['empieza 1', 'termina 1', 'empieza 2', 'termina 2'])
  })

  it('un guardado que falla devuelve false y no corta los siguientes', async () => {
    const save = vi
      .fn<() => Promise<boolean>>()
      .mockRejectedValueOnce(new Error('falló'))
      .mockResolvedValueOnce(true)
    registry.registerEditor('editor-1', { view: fakeView(), format: FORMAT, diskHash: HASH, keepMine: false }, save)
    await expect(registry.saveEditor('editor-1')).resolves.toBe(false)
    await expect(registry.saveEditor('editor-1')).resolves.toBe(true)
  })

  it('setDiskHash cambia el hash y avisa a quien escucha solo si cambió', () => {
    registry.registerEditor('editor-1', { view: fakeView(), format: FORMAT, diskHash: HASH, keepMine: false }, async () => true)
    const listener = vi.fn()
    registry.subscribeEditors(listener)
    registry.setDiskHash('editor-1', 'b'.repeat(64))
    expect(registry.diskHashOf('editor-1')).toBe('b'.repeat(64))
    expect(listener).toHaveBeenCalledTimes(1)
    registry.setDiskHash('editor-1', 'b'.repeat(64))
    expect(listener).toHaveBeenCalledTimes(1)
    expect(registry.diskHashOf('editor-9')).toBeNull()
  })

  it('la posición del cursor se guarda por editor y avisa a quien la muestra', () => {
    const listener = vi.fn()
    registry.subscribeCursor(listener)
    expect(registry.cursorOf('editor-1')).toBeNull()
    registry.setCursor('editor-1', { line: 3, col: 2 })
    expect(registry.cursorOf('editor-1')).toEqual({ line: 3, col: 2 })
    expect(listener).toHaveBeenCalledTimes(1)
  })
})
