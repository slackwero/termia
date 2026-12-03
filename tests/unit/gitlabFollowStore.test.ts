import { mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { FollowStore } from '../../src/main/gitlab/FollowStore'

const dir = (): string => mkdtempSync(join(tmpdir(), 'termia-seguimiento-'))

describe('FollowStore', () => {
  it('empieza vacío sin archivo', async () => {
    const s = new FollowStore({ file: join(dir(), 'gitlab-seguimiento.json') })
    await s.load()
    expect(s.followed('/u/centro')).toEqual([])
    expect(s.hidden('/u/centro').size).toBe(0)
  })

  it('empieza vacío con un archivo dañado', async () => {
    const file = join(dir(), 'gitlab-seguimiento.json')
    writeFileSync(file, '{ no es json')
    const s = new FollowStore({ file })
    await s.load()
    expect(s.followed('/u/centro')).toEqual([])
  })

  it('follow guarda y saca de ocultos; hide oculta y saca de seguidos', async () => {
    const file = join(dir(), 'gitlab-seguimiento.json')
    const s = new FollowStore({ file })
    await s.load()
    await s.hide('/u/centro', 'grupo/api-pagos')
    await s.follow('/u/centro', '/u/vecinos/api-pagos', 'grupo/api-pagos')
    expect(s.followed('/u/centro')).toEqual([{ clone: '/u/vecinos/api-pagos', project: 'grupo/api-pagos' }])
    expect(s.hidden('/u/centro').has('grupo/api-pagos')).toBe(false)
    await s.hide('/u/centro', 'grupo/api-pagos')
    expect(s.followed('/u/centro')).toEqual([])
    expect(s.hidden('/u/centro').has('grupo/api-pagos')).toBe(true)
    // Las carpetas no se mezclan.
    expect(s.hidden('/u/otra').size).toBe(0)
  })

  it('seguir dos veces el mismo proyecto no lo repite', async () => {
    const s = new FollowStore({ file: join(dir(), 'f.json') })
    await s.load()
    await s.follow('/u/centro', '/u/vecinos/api-pagos', 'grupo/api-pagos')
    await s.follow('/u/centro', '/u/otra/api-pagos', 'grupo/api-pagos')
    expect(s.followed('/u/centro')).toEqual([{ clone: '/u/otra/api-pagos', project: 'grupo/api-pagos' }])
  })

  it('persiste con el formato acordado y modo 600', async () => {
    const file = join(dir(), 'gitlab-seguimiento.json')
    const s = new FollowStore({ file })
    await s.load()
    await s.follow('/u/centro', '/u/vecinos/api-pagos', 'grupo/api-pagos')
    await s.hide('/u/centro', 'grupo/viejo')
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({
      version: 1,
      carpetas: { '/u/centro': { seguidos: [{ clon: '/u/vecinos/api-pagos', proyecto: 'grupo/api-pagos' }], ocultos: ['grupo/viejo'] } }
    })
    expect(statSync(file).mode & 0o777).toBe(0o600)
    const again = new FollowStore({ file })
    await again.load()
    expect(again.followed('/u/centro')).toHaveLength(1)
    expect(again.hidden('/u/centro').has('grupo/viejo')).toBe(true)
  })

  it('ignora entradas con forma inválida al leer', async () => {
    const file = join(dir(), 'f.json')
    writeFileSync(
      file,
      JSON.stringify({
        version: 1,
        carpetas: {
          relativa: { seguidos: [], ocultos: ['g/p'] },
          '/u/centro': { seguidos: [{ clon: 'relativo', proyecto: 'g/p' }, { clon: '/u/a', proyecto: 'sin-barra' }, { clon: '/u/b', proyecto: 'g/b' }], ocultos: ['g/x', 3] }
        }
      })
    )
    const s = new FollowStore({ file })
    await s.load()
    expect(s.followed('/u/centro')).toEqual([{ clone: '/u/b', project: 'g/b' }])
    expect([...s.hidden('/u/centro')]).toEqual(['g/x'])
    expect(s.hidden('relativa').size).toBe(0)
  })

  it('tope de 50 entradas por lista', async () => {
    const s = new FollowStore({ file: join(dir(), 'f.json') })
    await s.load()
    for (let i = 0; i < 55; i++) await s.hide('/u/centro', `g/p${i}`)
    expect(s.hidden('/u/centro').size).toBe(50)
    expect(s.hidden('/u/centro').has('g/p54')).toBe(true)
  })

  it('dos cambios a la vez no dañan el archivo ni se pierden', async () => {
    const file = join(dir(), 'f.json')
    const s = new FollowStore({ file })
    await s.load()
    await Promise.all([s.hide('/u/centro', 'g/a'), s.hide('/u/centro', 'g/b'), s.follow('/u/centro', '/u/c', 'g/c')])
    const again = new FollowStore({ file })
    await again.load()
    expect([...again.hidden('/u/centro')].sort()).toEqual(['g/a', 'g/b'])
    expect(again.followed('/u/centro')).toEqual([{ clone: '/u/c', project: 'g/c' }])
  })
})

