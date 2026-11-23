import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { RoutesStore } from '../../src/main/store/RoutesStore'

function dir(): string {
  return mkdtempSync(join(tmpdir(), 'termia-routes-'))
}

describe('RoutesStore', () => {
  it('arranca vacío si no hay archivos', async () => {
    expect(await new RoutesStore(dir()).load()).toEqual({ favorites: [], recents: [], colors: {} })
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

  it('setColor de una ruta que no es favorita se guarda y con null se borra', async () => {
    const d = dir()
    const store = new RoutesStore(d)
    await store.setColor('/Users/ana/proyectos/demo', '#F78FB3')
    expect((await new RoutesStore(d).load()).colors).toEqual({ '/Users/ana/proyectos/demo': '#F78FB3' })
    await store.setColor('/Users/ana/proyectos/demo', null)
    expect((await new RoutesStore(d).load()).colors).toEqual({})
  })

  it('setColor de una favorita cambia su color y no deja entrada en el mapa', async () => {
    const store = new RoutesStore(dir())
    await store.setColor('/a', '#79B8FF')
    await store.addFavorite('/a')
    await store.setColor('/a', '#C792EA')
    const s = await store.load()
    expect(s.favorites[0]?.color).toBe('#C792EA')
    expect(s.colors).toEqual({})
  })

  it('agregar a Favoritas una ruta con color guardado pasa el color a la favorita', async () => {
    const store = new RoutesStore(dir())
    await store.setColor('/p', '#F78FB3')
    await store.addFavorite('/p')
    let s = await store.load()
    expect(s.favorites[0]?.color).toBe('#F78FB3')
    expect(s.colors).toEqual({})
    // Y desde el menú de la favorita se puede volver a automático.
    await store.updateFavorite('/p', { color: null })
    s = await store.load()
    expect(s.favorites[0]?.color).toBeNull()
    expect(s.colors).toEqual({})
  })

  it('si falla la escritura de un segundo archivo, la memoria queda igual que el disco', async () => {
    const d = dir()
    const store = new RoutesStore(d)
    await store.setColor('/p', '#F78FB3')
    // colors.json pasa a ser una carpeta con algo dentro: reemplazarlo falla.
    rmSync(join(d, 'colors.json'))
    mkdirSync(join(d, 'colors.json', 'x'), { recursive: true })
    // Agregar la favorita escribe favorites.json (bien) y colors.json (falla).
    await expect(store.addFavorite('/p')).rejects.toThrow()
    const onDisk = JSON.parse(readFileSync(join(d, 'favorites.json'), 'utf8')) as unknown
    expect((await store.load()).favorites).toEqual(onDisk)
    expect((await store.load()).favorites.map((f) => f.path)).toEqual(['/p'])
  })

  it('setColor rechaza un color fuera de la paleta y una ruta relativa', async () => {
    const store = new RoutesStore(dir())
    await expect(store.setColor('/a', '#000000' as never)).rejects.toThrow()
    await expect(store.setColor('relativa', '#79B8FF')).rejects.toThrow()
  })

  it('un colors.json inválido se lee como vacío', async () => {
    const d = dir()
    writeFileSync(join(d, 'colors.json'), JSON.stringify({ '/a': '#000000' }))
    expect((await new RoutesStore(d).load()).colors).toEqual({})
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
