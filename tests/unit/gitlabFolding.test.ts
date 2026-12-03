import { describe, expect, it } from 'vitest'
import { isGroupOpen, isRepoOpen, readFolds, saveFolds, withGroup, withRepo, type FoldStorage } from '../../src/renderer/src/state/gitlabFolding'

function fakeStorage(init: Record<string, string> = {}): FoldStorage {
  const m = new Map(Object.entries(init))
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v) }
}

describe('lo plegado en la vista GitLab', () => {
  it('un grupo sin tocar sigue a la consola activa; tocado, manda lo elegido', () => {
    let f = readFolds(null)
    expect(isGroupOpen(f, '/u/a', true)).toBe(true)
    expect(isGroupOpen(f, '/u/a', false)).toBe(false)
    f = withGroup(f, '/u/a', false)
    expect(isGroupOpen(f, '/u/a', true)).toBe(false)
    f = withGroup(f, '/u/b', true)
    expect(isGroupOpen(f, '/u/b', false)).toBe(true)
  })

  it('un repo sin tocar está abierto; plegado se recuerda por carpeta y repo', () => {
    const f = withRepo(readFolds(null), '/u/a', 'g/p', false)
    expect(isRepoOpen(f, '/u/a', 'g/p')).toBe(false)
    expect(isRepoOpen(f, '/u/b', 'g/p')).toBe(true)
    expect(isRepoOpen(f, '/u/a', 'g/otro')).toBe(true)
  })

  it('se guarda y se vuelve a leer igual, con rutas y proyectos raros', () => {
    const mem = fakeStorage()
    let f = withGroup(readFolds(mem), '/Users/ana/Mis repos/ñandú', true)
    f = withRepo(f, '/Users/ana/Mis repos/ñandú', 'grupo/sub/proyecto.x', false)
    saveFolds(mem, f)
    const back = readFolds(mem)
    expect(isGroupOpen(back, '/Users/ana/Mis repos/ñandú', false)).toBe(true)
    expect(isRepoOpen(back, '/Users/ana/Mis repos/ñandú', 'grupo/sub/proyecto.x')).toBe(false)
  })

  it('algo ilegible, con otra forma, o un almacenamiento que lanza: todo sin tocar', () => {
    for (const raw of ['{roto', '"texto"', '{"grupos":"x","repos":[[1,true],["a"]]}']) {
      const f = readFolds(fakeStorage({ 'termia.gitlabPlegado': raw }))
      expect(f.groups.size + f.repos.size).toBe(0)
    }
    const throwing: FoldStorage = {
      getItem: () => {
        throw new Error('x')
      },
      setItem: () => {
        throw new Error('x')
      }
    }
    expect(readFolds(throwing).groups.size).toBe(0)
    expect(() => saveFolds(throwing, withGroup(readFolds(null), '/u/a', true))).not.toThrow()
  })

  it('tiene tope: 200 carpetas y 400 repos, y sale lo tocado hace más tiempo', () => {
    let f = readFolds(null)
    for (let i = 0; i < 201; i++) f = withGroup(f, `/u/${i}`, true)
    expect(f.groups.size).toBe(200)
    expect(f.groups.has('/u/0')).toBe(false)
    // Tocarla de nuevo la pasa al final: la que sale después es otra.
    f = withGroup(f, '/u/1', false)
    f = withGroup(f, '/u/nueva', true)
    expect(f.groups.has('/u/1')).toBe(true)
    expect(f.groups.has('/u/2')).toBe(false)
    for (let i = 0; i < 401; i++) f = withRepo(f, '/u/a', `g/${i}`, false)
    expect(f.repos.size).toBe(400)
    expect(isRepoOpen(f, '/u/a', 'g/0')).toBe(true)
    expect(isRepoOpen(f, '/u/a', 'g/400')).toBe(false)
  })
})
