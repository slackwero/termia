import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FileWatcher } from '../../src/main/files/FileWatcher'
import type { FilesChange } from '../../src/shared/files'

type Listener = (event: string, name: string | null) => void
interface Falso {
  path: string
  listener: Listener
  cerrado: boolean
}

function crear(readHash: (root: string, rel: string) => Promise<string | null> = async () => null) {
  const abiertos: Falso[] = []
  const emitidos: FilesChange[] = []
  const watch = ((path: string, _opts: unknown, listener: Listener) => {
    const w: Falso = { path, listener, cerrado: false }
    abiertos.push(w)
    return { close: () => (w.cerrado = true), on: () => undefined }
  }) as never
  const fw = new FileWatcher({ watch, readHash, emit: (e) => emitidos.push(e) })
  return { fw, abiertos, emitidos }
}

const H1 = 'a'.repeat(64)
const H2 = 'b'.repeat(64)

describe('FileWatcher', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('tres eventos de una carpeta en 150 ms emiten un solo cambio de carpeta', async () => {
    const { fw, abiertos, emitidos } = crear()
    fw.set({ root: '/p', dirs: ['src'], files: [] })
    expect(abiertos[0]!.path).toBe('/p/src')
    abiertos[0]!.listener('change', 'a.ts')
    await vi.advanceTimersByTimeAsync(50)
    abiertos[0]!.listener('rename', 'b.ts')
    await vi.advanceTimersByTimeAsync(50)
    abiertos[0]!.listener('change', 'a.ts')
    await vi.advanceTimersByTimeAsync(300)
    expect(emitidos).toEqual([{ root: '/p', rel: 'src', kind: 'dir' }])
  })

  it('una carpeta con eventos cada 100 ms sin pausa emite igual, a los 500 ms del primero como mucho', async () => {
    const { fw, abiertos, emitidos } = crear()
    fw.set({ root: '/p', dirs: [''], files: [] })
    // Un archivo que se escribe sin parar (un registro): nunca hay 150 ms de calma.
    for (let i = 0; i < 5; i++) {
      abiertos[0]!.listener('change', 'registro.log')
      await vi.advanceTimersByTimeAsync(100)
    }
    abiertos[0]!.listener('change', 'registro.log')
    await vi.advanceTimersByTimeAsync(0)
    // t = 500: se cumple la espera máxima desde el primer evento.
    expect(emitidos).toEqual([{ root: '/p', rel: '', kind: 'dir' }])
    // Y sigue: con los eventos de siempre, otra vez a los 500 ms.
    for (let i = 0; i < 5; i++) {
      await vi.advanceTimersByTimeAsync(100)
      abiertos[0]!.listener('change', 'registro.log')
    }
    await vi.advanceTimersByTimeAsync(0)
    expect(emitidos).toHaveLength(2)
  })

  it('un archivo abierto que se escribe sin pausa también avisa a los 500 ms como mucho', async () => {
    let n = 0
    const { fw, abiertos, emitidos } = crear(async () => (++n).toString(16).padStart(64, '0'))
    fw.set({ root: null, dirs: [], files: [{ root: '/p', rel: 'registro.log', hash: H1 }] })
    for (let i = 0; i < 6; i++) {
      abiertos[0]!.listener('change', 'registro.log')
      await vi.advanceTimersByTimeAsync(100)
    }
    expect(emitidos).toHaveLength(1)
    expect(emitidos[0]).toMatchObject({ root: '/p', rel: 'registro.log', kind: 'file' })
  })

  it('la raíz del proyecto se vigila con la ruta vacía', async () => {
    const { fw, abiertos, emitidos } = crear()
    fw.set({ root: '/p', dirs: [''], files: [] })
    expect(abiertos[0]!.path).toBe('/p')
    abiertos[0]!.listener('rename', 'x')
    await vi.advanceTimersByTimeAsync(300)
    expect(emitidos).toEqual([{ root: '/p', rel: '', kind: 'dir' }])
  })

  it('un evento sin nombre de archivo también emite', async () => {
    const { fw, abiertos, emitidos } = crear()
    fw.set({ root: '/p', dirs: ['src'], files: [] })
    abiertos[0]!.listener('rename', null)
    await vi.advanceTimersByTimeAsync(300)
    expect(emitidos).toHaveLength(1)
  })

  it('un archivo cuyo hash no cambió no emite (guardar desde TermIA no recarga)', async () => {
    const { fw, abiertos, emitidos } = crear(async () => H1)
    fw.set({ root: null, dirs: [], files: [{ root: '/p', rel: 'a.ts', hash: H1 }] })
    expect(abiertos[0]!.path).toBe('/p')
    abiertos[0]!.listener('rename', 'a.ts')
    await vi.advanceTimersByTimeAsync(300)
    expect(emitidos).toEqual([])
  })

  it('un archivo cuyo hash cambió emite el hash nuevo y no lo repite', async () => {
    const { fw, abiertos, emitidos } = crear(async () => H2)
    fw.set({ root: null, dirs: [], files: [{ root: '/p', rel: 'a.ts', hash: H1 }] })
    abiertos[0]!.listener('change', 'a.ts')
    await vi.advanceTimersByTimeAsync(300)
    abiertos[0]!.listener('change', 'a.ts')
    await vi.advanceTimersByTimeAsync(300)
    expect(emitidos).toEqual([{ root: '/p', rel: 'a.ts', kind: 'file', hash: H2 }])
  })

  it('noteSaved adopta el hash de un guardado de TermIA sin esperar a la interfaz: su evento no emite', async () => {
    const { fw, abiertos, emitidos } = crear(async () => H2)
    fw.set({ root: null, dirs: [], files: [{ root: '/p', rel: 'sub/a.ts', hash: H1 }] })
    fw.noteSaved('/p', 'sub/a.ts', H2)
    abiertos[0]!.listener('rename', 'a.ts')
    await vi.advanceTimersByTimeAsync(300)
    expect(emitidos).toEqual([])
  })

  it('noteSaved de un archivo que no se vigila no hace nada', () => {
    const { fw } = crear()
    expect(() => fw.noteSaved('/p', 'otro.ts', H2)).not.toThrow()
  })

  it('una lectura en vuelo cuando llega un guardado no emite lo que leyó: vuelve a leer', async () => {
    let soltar: (h: string) => void = () => {}
    const lecturas: string[] = []
    const readHash = vi.fn(
      () =>
        new Promise<string>((r) => {
          soltar = (h) => {
            lecturas.push(h)
            r(h)
          }
        })
    )
    const { fw, abiertos, emitidos } = crear(readHash)
    fw.set({ root: null, dirs: [], files: [{ root: '/p', rel: 'a.ts', hash: H1 }] })
    abiertos[0]!.listener('change', 'a.ts')
    await vi.advanceTimersByTimeAsync(200)
    expect(readHash).toHaveBeenCalledTimes(1)
    // Mientras se leía, TermIA guardó H2: lo leído pudo ser de antes del guardado.
    fw.noteSaved('/p', 'a.ts', H2)
    soltar(H1)
    await vi.advanceTimersByTimeAsync(0)
    expect(emitidos).toEqual([])
    // Se vuelve a leer, y lo que hay en el disco decide.
    await vi.advanceTimersByTimeAsync(200)
    expect(readHash).toHaveBeenCalledTimes(2)
    soltar(H2)
    await vi.advanceTimersByTimeAsync(0)
    expect(emitidos).toEqual([])
    expect(lecturas).toEqual([H1, H2])
  })

  it('un hash nulo emite el borrado', async () => {
    const { fw, abiertos, emitidos } = crear(async () => null)
    fw.set({ root: null, dirs: [], files: [{ root: '/p', rel: 'a.ts', hash: H1 }] })
    abiertos[0]!.listener('rename', 'a.ts')
    await vi.advanceTimersByTimeAsync(300)
    expect(emitidos).toEqual([{ root: '/p', rel: 'a.ts', kind: 'file', hash: null }])
  })

  it('un evento de otro archivo de la misma carpeta no dispara la lectura del archivo', async () => {
    const readHash = vi.fn(async () => H2)
    const { fw, abiertos, emitidos } = crear(readHash)
    fw.set({ root: null, dirs: [], files: [{ root: '/p', rel: 'sub/a.ts', hash: H1 }] })
    expect(abiertos[0]!.path).toBe('/p/sub')
    abiertos[0]!.listener('change', 'otro.ts')
    await vi.advanceTimersByTimeAsync(300)
    expect(readHash).not.toHaveBeenCalled()
    expect(emitidos).toEqual([])
  })

  it('set con un conjunto menor cierra los watchers sobrantes y conserva los demás', () => {
    const { fw, abiertos } = crear()
    fw.set({ root: '/p', dirs: ['a', 'b'], files: [] })
    fw.set({ root: '/p', dirs: ['a'], files: [] })
    expect(abiertos).toHaveLength(2)
    expect(abiertos.find((w) => w.path === '/p/a')?.cerrado).toBe(false)
    expect(abiertos.find((w) => w.path === '/p/b')?.cerrado).toBe(true)
  })

  it('un evento pendiente de una carpeta que ya no se vigila no emite', async () => {
    const { fw, abiertos, emitidos } = crear()
    fw.set({ root: '/p', dirs: ['a'], files: [] })
    abiertos[0]!.listener('change', 'x')
    fw.set({ root: '/p', dirs: [], files: [] })
    await vi.advanceTimersByTimeAsync(300)
    expect(emitidos).toEqual([])
  })

  it('dispose cierra todos', () => {
    const { fw, abiertos } = crear()
    fw.set({ root: '/p', dirs: ['a', 'b'], files: [{ root: '/q', rel: 'f', hash: null }] })
    fw.dispose()
    expect(abiertos.every((w) => w.cerrado)).toBe(true)
  })

  it('tras dispose, una lectura que estaba en vuelo no emite', async () => {
    let soltar: (h: string) => void = () => {}
    const { fw, abiertos, emitidos } = crear(() => new Promise<string>((r) => (soltar = r)))
    fw.set({ root: null, dirs: [], files: [{ root: '/p', rel: 'a.ts', hash: H1 }] })
    abiertos[0]!.listener('change', 'a.ts')
    await vi.advanceTimersByTimeAsync(200)
    fw.dispose()
    soltar(H2)
    await vi.advanceTimersByTimeAsync(0)
    expect(emitidos).toEqual([])
  })

  it('un set que llega después de dispose no abre nada', () => {
    const { fw, abiertos } = crear()
    fw.dispose()
    fw.set({ root: '/p', dirs: ['a'], files: [{ root: '/q', rel: 'f', hash: null }] })
    expect(abiertos).toEqual([])
  })

  it('si watch lanza (carpeta inexistente) se ignora, abre las demás y un set posterior lo reintenta', () => {
    const intentos: string[] = []
    const abiertas: string[] = []
    let falla = true
    const watch = ((path: string) => {
      intentos.push(path)
      if (falla && path === '/p/x') throw new Error('ENOENT ' + path)
      abiertas.push(path)
      return { close: () => undefined, on: () => undefined }
    }) as never
    const fw = new FileWatcher({ watch, readHash: async () => null, emit: () => undefined })
    expect(() => fw.set({ root: '/p', dirs: ['x', 'y'], files: [] })).not.toThrow()
    expect(abiertas).toEqual(['/p/y'])
    // La carpeta ya existe: el siguiente conjunto la vuelve a intentar, y la otra no se reabre.
    falla = false
    fw.set({ root: '/p', dirs: ['x', 'y'], files: [] })
    expect(intentos).toEqual(['/p/x', '/p/y', '/p/x'])
    expect(abiertas).toEqual(['/p/y', '/p/x'])
  })

  it('si watch lanza al vigilar la carpeta de un archivo, un set posterior lo reintenta', () => {
    const intentos: string[] = []
    let falla = true
    const watch = ((path: string) => {
      intentos.push(path)
      if (falla) throw new Error('ENOENT ' + path)
      return { close: () => undefined, on: () => undefined }
    }) as never
    const fw = new FileWatcher({ watch, readHash: async () => null, emit: () => undefined })
    const set = { root: null, dirs: [], files: [{ root: '/p', rel: 'sub/a.ts', hash: null }] }
    fw.set(set)
    falla = false
    fw.set(set)
    fw.set(set)
    expect(intentos).toEqual(['/p/sub', '/p/sub'])
  })

  it('la carpeta de los archivos abiertos se cierra al sacar el último de ellos, no antes', () => {
    const { fw, abiertos } = crear()
    const a = { root: '/p', rel: 'sub/a.ts', hash: H1 }
    const b = { root: '/p', rel: 'sub/b.ts', hash: H1 }
    fw.set({ root: null, dirs: [], files: [a, b] })
    expect(abiertos.map((w) => w.path)).toEqual(['/p/sub'])
    fw.set({ root: null, dirs: [], files: [b] })
    expect(abiertos[0]!.cerrado).toBe(false)
    fw.set({ root: null, dirs: [], files: [] })
    expect(abiertos[0]!.cerrado).toBe(true)
    expect(abiertos).toHaveLength(1)
  })
})
