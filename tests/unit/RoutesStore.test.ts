import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { RoutesStore } from '../../src/main/store/RoutesStore'

function dir(): string {
  return mkdtempSync(join(tmpdir(), 'termia-routes-'))
}

describe('RoutesStore', () => {
  it('arranca vacío si no hay archivos', async () => {
    expect(await new RoutesStore(dir()).load()).toEqual({ favorites: [], recents: [] })
  })

  it('agrega, renombra, colorea y quita favoritas', async () => {
    const d = dir()
    const store = new RoutesStore(d, () => 7)
    await store.addFavorite('/Users/ana/proyectos/demo')
    await store.updateFavorite('/Users/ana/proyectos/demo', { name: 'Demo', color: '#C792EA' })
    expect((await store.load()).favorites).toEqual([
      { path: '/Users/ana/proyectos/demo', name: 'Demo', color: '#C792EA', addedAt: 7 }
    ])
    // Persiste: otra instancia lee lo mismo.
    expect((await new RoutesStore(d).load()).favorites[0]?.name).toBe('Demo')
    await store.updateFavorite('/Users/ana/proyectos/demo', { name: null, color: null })
    expect((await store.load()).favorites[0]).toMatchObject({ name: null, color: null })
    await store.removeFavorite('/Users/ana/proyectos/demo')
    expect((await store.load()).favorites).toEqual([])
  })

  it('no duplica una favorita', async () => {
    const store = new RoutesStore(dir())
    await store.addFavorite('/a')
    await store.addFavorite('/a')
    expect((await store.load()).favorites).toHaveLength(1)
  })

  it('un JSON dañado se renombra a .bak y se empieza vacío', async () => {
    const d = dir()
    writeFileSync(join(d, 'favorites.json'), '{')
    expect((await new RoutesStore(d).load()).favorites).toEqual([])
    expect(existsSync(join(d, 'favorites.json.bak'))).toBe(true)
  })

  it('un color fuera de la paleta se rechaza', async () => {
    const store = new RoutesStore(dir())
    await store.addFavorite('/a')
    await expect(store.updateFavorite('/a', { color: '#000000' as never })).rejects.toThrow()
  })

  it('dos escrituras simultáneas no se pierden', async () => {
    const d = dir()
    const store = new RoutesStore(d)
    await Promise.all([store.addFavorite('/a'), store.addFavorite('/b')])
    expect((await new RoutesStore(d).load()).favorites.map((f) => f.path)).toEqual(['/a', '/b'])
  })

  it('touchRecent pone la ruta al frente', async () => {
    let t = 0
    const store = new RoutesStore(dir(), () => ++t)
    await store.touchRecent('/a')
    await store.touchRecent('/b')
    await store.touchRecent('/a')
    expect((await store.load()).recents.map((r) => r.path)).toEqual(['/a', '/b'])
  })

  it('exists informa las rutas que ya no están', async () => {
    const d = dir()
    mkdirSync(join(d, 'esta'))
    const store = new RoutesStore(d)
    expect(await store.exists([join(d, 'esta'), join(d, 'no-esta')])).toEqual({
      [join(d, 'esta')]: true,
      [join(d, 'no-esta')]: false
    })
  })
})
