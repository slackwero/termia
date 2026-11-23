import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SearchRequest, SearchResult } from '../../src/shared/search'
import {
  DEBOUNCE_MS,
  FOCUS_FRESH_MS,
  RETRY_MS,
  clickColumns,
  foldedIn,
  messageFor,
  runSearch,
  shouldApplyFocus,
  toggleFolded,
  visibleResult,
  type SearchApi,
  type SearchEvents
} from '../../src/renderer/src/components/tools/searchFlow'

const req: SearchRequest = { root: '/p/uno', query: 'foo', caseSensitive: false, regex: false }
const ok: SearchResult = { status: 'ok', files: [], total: 0, truncated: false }

interface Pedido {
  id: string
  resolve: (r: SearchResult) => void
  reject: (e: unknown) => void
}

function crear() {
  const pedidos: Pedido[] = []
  const cancelados: string[] = []
  const api: SearchApi = {
    start: (id) => new Promise<SearchResult>((resolve, reject) => pedidos.push({ id, resolve, reject })),
    cancel: (id) => void cancelados.push(id)
  }
  const eventos = { results: [] as Array<{ root: string; result: SearchResult }>, settled: 0 }
  const ev: SearchEvents = {
    onResult: (root, result) => eventos.results.push({ root, result }),
    onSettled: () => void eventos.settled++
  }
  let n = 0
  const nextId = (): string => `s-${++n}`
  return { api, pedidos, cancelados, eventos, ev, nextId }
}

const vaciar = async (): Promise<void> => {
  await vi.advanceTimersByTimeAsync(0)
}

describe('runSearch', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('espera la pausa de la tecla antes de buscar y entrega el resultado con su raíz', async () => {
    const t = crear()
    runSearch(t.api, req, t.ev, t.nextId)
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS - 1)
    expect(t.pedidos).toHaveLength(0)
    await vi.advanceTimersByTimeAsync(1)
    expect(t.pedidos).toHaveLength(1)
    t.pedidos[0]!.resolve(ok)
    await vaciar()
    expect(t.eventos.results).toEqual([{ root: '/p/uno', result: ok }])
  })

  it('al limpiar cancela la búsqueda en curso y descarta su respuesta tardía', async () => {
    const t = crear()
    const parar = runSearch(t.api, req, t.ev, t.nextId)
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS)
    parar()
    expect(t.cancelados).toEqual(['s-1'])
    t.pedidos[0]!.resolve(ok)
    await vaciar()
    expect(t.eventos.results).toEqual([])
    expect(t.eventos.settled).toBe(0)
  })

  it('al limpiar antes de la pausa no lanza nada ni cancela nada', async () => {
    const t = crear()
    const parar = runSearch(t.api, req, t.ev, t.nextId)
    parar()
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS * 2)
    expect(t.pedidos).toHaveLength(0)
    expect(t.cancelados).toEqual([])
  })

  it('un canceled que no es de una búsqueda vieja deja de esperar: no se queda pendiente', async () => {
    const t = crear()
    runSearch(t.api, req, t.ev, t.nextId)
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS)
    t.pedidos[0]!.resolve({ status: 'canceled' })
    await vaciar()
    expect(t.eventos.settled).toBe(1)
    expect(t.eventos.results).toEqual([])
  })

  it('cualquier rechazo del IPC se muestra como failed, no como no-rg', async () => {
    const t = crear()
    runSearch(t.api, req, t.ev, t.nextId)
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS)
    t.pedidos[0]!.reject(new Error('Error invoking remote method'))
    await vaciar()
    expect(t.eventos.results).toEqual([{ root: '/p/uno', result: { status: 'failed' } }])
  })

  describe('reintento único ante «carpeta no permitida»', () => {
    it('reintenta una vez a los RETRY_MS con otro id y muestra lo que responda el reintento', async () => {
      const t = crear()
      runSearch(t.api, req, t.ev, t.nextId)
      await vi.advanceTimersByTimeAsync(DEBOUNCE_MS)
      t.pedidos[0]!.resolve({ status: 'not-allowed' })
      await vaciar()
      // Todavía no se muestra nada: se espera al reintento.
      expect(t.eventos.results).toEqual([])
      expect(t.pedidos).toHaveLength(1)
      await vi.advanceTimersByTimeAsync(RETRY_MS - 1)
      expect(t.pedidos).toHaveLength(1)
      await vi.advanceTimersByTimeAsync(1)
      expect(t.pedidos).toHaveLength(2)
      expect(t.pedidos[1]!.id).not.toBe(t.pedidos[0]!.id)
      t.pedidos[1]!.resolve(ok)
      await vaciar()
      expect(t.eventos.results).toEqual([{ root: '/p/uno', result: ok }])
    })

    it('si el reintento también da not-allowed, lo muestra y no vuelve a intentar', async () => {
      const t = crear()
      runSearch(t.api, req, t.ev, t.nextId)
      await vi.advanceTimersByTimeAsync(DEBOUNCE_MS)
      t.pedidos[0]!.resolve({ status: 'not-allowed' })
      await vi.advanceTimersByTimeAsync(RETRY_MS)
      t.pedidos[1]!.resolve({ status: 'not-allowed' })
      await vaciar()
      expect(t.eventos.results).toEqual([{ root: '/p/uno', result: { status: 'not-allowed' } }])
      await vi.advanceTimersByTimeAsync(RETRY_MS * 4)
      expect(t.pedidos).toHaveLength(2)
    })

    it('si se limpia durante la espera del reintento, no se lanza', async () => {
      const t = crear()
      const parar = runSearch(t.api, req, t.ev, t.nextId)
      await vi.advanceTimersByTimeAsync(DEBOUNCE_MS)
      t.pedidos[0]!.resolve({ status: 'not-allowed' })
      await vaciar()
      parar()
      await vi.advanceTimersByTimeAsync(RETRY_MS * 2)
      expect(t.pedidos).toHaveLength(1)
      expect(t.eventos.results).toEqual([])
    })
  })
})

describe('messageFor', () => {
  it('cada estado de error tiene su texto', () => {
    expect(messageFor('invalid-regex')).toBe('La expresión regular no es válida.')
    expect(messageFor('timeout')).toBe('La búsqueda tardó más de 20 s y se cortó. Afina lo que buscas.')
    expect(messageFor('no-rg')).toBe('No se encontró ripgrep: la búsqueda no está disponible.')
    expect(messageFor('not-allowed')).toBe('TermIA no puede buscar en esta carpeta: no es la de ninguna consola abierta.')
    expect(messageFor('too-broad')).toBe('Abre una consola dentro de una carpeta de proyecto.')
    expect(messageFor('failed')).toBe('La búsqueda falló.')
  })
})

describe('visibleResult', () => {
  it('no entrega un resultado que es de otra raíz', () => {
    expect(visibleResult({ root: '/p/uno', result: ok }, '/p/uno')).toBe(ok)
    expect(visibleResult({ root: '/p/uno', result: ok }, '/p/dos')).toBeNull()
    expect(visibleResult(null, '/p/uno')).toBeNull()
  })
})

describe('archivos plegados', () => {
  it('se conservan por ruta mientras no cambie la raíz', () => {
    let f = toggleFolded(null, '/p/uno', 'src/a.ts')
    f = toggleFolded(f, '/p/uno', 'notas.md')
    expect([...foldedIn(f, '/p/uno')].sort()).toEqual(['notas.md', 'src/a.ts'])
    // Desplegar uno.
    f = toggleFolded(f, '/p/uno', 'notas.md')
    expect([...foldedIn(f, '/p/uno')]).toEqual(['src/a.ts'])
  })

  it('al cambiar de raíz empiezan vacíos y no se arrastran al volver a plegar', () => {
    const f = toggleFolded(null, '/p/uno', 'src/a.ts')
    expect(foldedIn(f, '/p/dos').size).toBe(0)
    const g = toggleFolded(f, '/p/dos', 'x.ts')
    expect([...foldedIn(g, '/p/dos')]).toEqual(['x.ts'])
    expect(foldedIn(g, '/p/uno').size).toBe(0)
  })
})

describe('shouldApplyFocus', () => {
  it('atiende un pedido nuevo y reciente', () => {
    expect(shouldApplyFocus({ focusSeq: 2, focusAt: 1000 }, 1, 1000 + FOCUS_FRESH_MS)).toBe(true)
  })
  it('no atiende un pedido ya atendido', () => {
    expect(shouldApplyFocus({ focusSeq: 2, focusAt: 1000 }, 2, 1000)).toBe(false)
  })
  it('no atiende un pedido viejo que llega cuando el campo se monta mucho después', () => {
    expect(shouldApplyFocus({ focusSeq: 2, focusAt: 1000 }, 1, 1000 + FOCUS_FRESH_MS + 1)).toBe(false)
  })
})

describe('clickColumns', () => {
  const m = {
    line: 1,
    text: 'Foo foo',
    ranges: [[0, 3], [4, 7]] as Array<[number, number]>,
    rangeColumns: [[10, 13], [14, 17]] as Array<[number, number]>,
    hits: 2,
    columns: [10, 13] as [number, number]
  }

  it('un clic en la segunda coincidencia elige las columnas de la segunda, no las de la primera', () => {
    expect(clickColumns(m, 1)).toEqual([14, 17])
    expect(clickColumns(m, 0)).toEqual([10, 13])
  })

  it('un clic fuera de una coincidencia (o sin índice) elige la primera de la línea', () => {
    expect(clickColumns(m, undefined)).toEqual([10, 13])
    expect(clickColumns(m, 5)).toEqual([10, 13])
  })

  it('una línea sin columnas no selecciona nada', () => {
    expect(clickColumns({ ...m, columns: null, rangeColumns: [] }, undefined)).toBeNull()
  })
})
