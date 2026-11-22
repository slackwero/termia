import { describe, expect, it } from 'vitest'
import { consoleForPid, exposureOf, parseLsofListen } from '../../src/main/ports/lsof'

describe('parseLsofListen', () => {
  it('junta las direcciones del mismo puerto y proceso', () => {
    const out = 'p1234\ncnode\nn*:3000\nn[::]:3000\n'
    expect(parseLsofListen(out)).toEqual([{ port: 3000, pid: 1234, process: 'node', addresses: ['*', '[::]'] }])
  })

  it('separa los puertos distintos del mismo proceso y ordena por puerto', () => {
    const out = 'p5678\ncpython3.12\nn127.0.0.1:8000\nn[::1]:8000\np1234\ncnode\nn*:3000\nn*:9229\n'
    expect(parseLsofListen(out).map((p) => [p.port, p.pid])).toEqual([[3000, 1234], [8000, 5678], [9229, 1234]])
  })

  it('tolera líneas f y basura', () => {
    const out = 'p10\ncnode\nf23\nn*:80\nnbasura\nn*:99999\n'
    expect(parseLsofListen(out)).toEqual([{ port: 80, pid: 10, process: 'node', addresses: ['*'] }])
  })
})

describe('exposureOf', () => {
  it('distingue todo, local y dirección', () => {
    expect(exposureOf(['127.0.0.1', '*'])).toBe('all')
    expect(exposureOf(['0.0.0.0'])).toBe('all')
    expect(exposureOf(['[::]'])).toBe('all')
    expect(exposureOf(['127.0.0.1', '[::1]'])).toBe('local')
    expect(exposureOf(['192.168.0.5'])).toBe('address')
  })
})

describe('consoleForPid', () => {
  const parents = new Map([
    [300, { ppid: 200 }],
    [200, { ppid: 100 }],
    [100, { ppid: 1 }],
    [500, { ppid: 1 }]
  ])
  const shells = new Map([['c1', 100]])

  it('encuentra al nieto de una shell', () => {
    expect(consoleForPid(300, parents, shells)).toBe('c1')
    expect(consoleForPid(100, parents, shells)).toBe('c1')
  })

  it('da null para un proceso ajeno', () => {
    expect(consoleForPid(500, parents, shells)).toBeNull()
    expect(consoleForPid(999, parents, shells)).toBeNull()
  })

  it('da null ante un ciclo', () => {
    const cycle = new Map([[7, { ppid: 8 }], [8, { ppid: 7 }]])
    expect(consoleForPid(7, cycle, shells)).toBeNull()
  })
})
