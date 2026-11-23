import { describe, expect, it } from 'vitest'
import { groupConsolesByProject } from '../../src/renderer/src/components/consoles/consolesGrouping'
import type { ConsoleState } from '../../src/renderer/src/state/consoleState'

function consola(id: string, root: string | null): ConsoleState {
  return { id, project: root ? { root, name: root.split('/').pop() ?? root, inRepo: true } : null } as unknown as ConsoleState
}

describe('groupConsolesByProject', () => {
  it('agrupa las consolas del mismo proyecto y respeta el orden de aparición', () => {
    const groups = groupConsolesByProject([consola('1', '/p/a'), consola('2', '/p/b'), consola('3', '/p/a')])
    expect(groups.map((g) => g.root)).toEqual(['/p/a', '/p/b'])
    expect(groups[0]?.consoles.map((c) => c.id)).toEqual(['1', '3'])
    expect(groups[0]?.name).toBe('a')
  })

  it('deja «Sin proyecto» al final aunque aparezca primero', () => {
    const groups = groupConsolesByProject([consola('1', null), consola('2', '/p/a'), consola('3', null)])
    expect(groups.map((g) => g.name)).toEqual(['a', 'Sin proyecto'])
    expect(groups[1]?.root).toBeNull()
    expect(groups[1]?.consoles.map((c) => c.id)).toEqual(['1', '3'])
  })

  it('sin consolas no hay grupos', () => {
    expect(groupConsolesByProject([])).toEqual([])
  })
})

describe('groupConsolesByProject con fijadas', () => {
  it('las fijadas van primero en «Fijadas» y no se repiten en su proyecto', () => {
    const fija = { ...consola('2', '/p/a'), pinned: true } as ConsoleState
    const groups = groupConsolesByProject([consola('1', '/p/a'), fija, consola('3', null)])
    expect(groups.map((g) => g.name)).toEqual(['Fijadas', 'a', 'Sin proyecto'])
    expect(groups[0]?.key).toBe('pinned')
    expect(groups[0]?.root).toBeNull()
    expect(groups[0]?.consoles.map((c) => c.id)).toEqual(['2'])
    expect(groups[1]?.consoles.map((c) => c.id)).toEqual(['1'])
  })
})
