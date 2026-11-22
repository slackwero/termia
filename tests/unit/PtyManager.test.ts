import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PtyManager, type PtyLike } from '../../src/main/pty/PtyManager'

class FakePty implements PtyLike {
  process = 'zsh'
  static nextPid = 4000
  pid = ++FakePty.nextPid
  written: Array<string | Buffer> = []
  resized: Array<[number, number]> = []
  killedWith: string[] = []
  paused = false
  private dataCb: (d: string) => void = () => {}
  private exitCb: (e: { exitCode: number }) => void = () => {}
  onData(cb: (d: string) => void) {
    this.dataCb = cb
    return { dispose() {} }
  }
  onExit(cb: (e: { exitCode: number }) => void) {
    this.exitCb = cb
    return { dispose() {} }
  }
  write(d: string | Buffer) {
    this.written.push(d)
  }
  resize(c: number, r: number) {
    this.resized.push([c, r])
  }
  kill(signal?: string) {
    this.killedWith.push(signal ?? '')
  }
  pause() {
    this.paused = true
  }
  resume() {
    this.paused = false
  }
  emit(d: string) {
    this.dataCb(d)
  }
  exit(code: number) {
    this.exitCb({ exitCode: code })
  }
}

let ptys: FakePty[]
let sent: Array<[string, unknown]>
let manager: PtyManager

function make(spawnImpl?: () => FakePty) {
  ptys = []
  sent = []
  manager = new PtyManager({
    spawn: () => {
      const p = spawnImpl ? spawnImpl() : new FakePty()
      ptys.push(p)
      return p
    },
    send: (channel, payload) => sent.push([channel, payload]),
    envFor: () => ({ file: '/bin/zsh', args: ['-l'], env: {} }),
    resolveCwd: (cwd) => cwd ?? '/Users/ana'
  })
}

beforeEach(() => {
  vi.useFakeTimers()
  make()
})
afterEach(() => vi.useRealTimers())

describe('PtyManager', () => {
  it('informa el nombre de la shell', () => {
    expect(manager.spawn({ cols: 80, rows: 24 }).shellName).toBe('zsh')
  })

  it('shellPids devuelve el pid de cada consola viva', () => {
    const a = manager.spawn({ cols: 80, rows: 24 })
    const b = manager.spawn({ cols: 80, rows: 24 })
    expect(manager.shellPids()).toEqual(new Map([[a.id, ptys[0]!.pid], [b.id, ptys[1]!.pid]]))
    ptys[0]!.exit(0)
    expect(manager.shellPids()).toEqual(new Map([[b.id, ptys[1]!.pid]]))
  })

  it('agrupa la salida en un mensaje cada 5 ms', () => {
    const { id } = manager.spawn({ cols: 80, rows: 24 })
    ptys[0]!.emit('a')
    ptys[0]!.emit('b')
    ptys[0]!.emit('c')
    expect(sent).toHaveLength(0)
    vi.advanceTimersByTime(5)
    expect(sent).toEqual([['pty:data', { id, data: 'abc' }]])
  })

  it('pausa con más de 100 000 caracteres sin confirmar y reanuda bajo 5 000', () => {
    const { id } = manager.spawn({ cols: 80, rows: 24 })
    ptys[0]!.emit('x'.repeat(100_001))
    vi.advanceTimersByTime(5)
    expect(ptys[0]!.paused).toBe(true)
    manager.ack(id, 90_000)
    expect(ptys[0]!.paused).toBe(true)
    manager.ack(id, 6_000)
    expect(ptys[0]!.paused).toBe(false)
  })

  it('ajusta resize a 1×1 como mínimo y no llama a resize con 0', () => {
    const { id } = manager.spawn({ cols: 80, rows: 24 })
    manager.resize(id, 0, 0)
    expect(ptys[0]!.resized).toEqual([[1, 1]])
  })

  it('emite pty:exit, manda la salida pendiente y olvida la consola', () => {
    const { id } = manager.spawn({ cols: 80, rows: 24 })
    ptys[0]!.emit('chao')
    ptys[0]!.exit(0)
    expect(sent).toEqual([
      ['pty:data', { id, data: 'chao' }],
      ['pty:exit', { id, exitCode: 0 }]
    ])
    expect(() => manager.write(id, 'x')).not.toThrow()
    expect(ptys[0]!.written).toEqual([])
  })

  it('escribe bytes tal cual, sin recodificarlos', () => {
    const { id } = manager.spawn({ cols: 80, rows: 24 })
    manager.write(id, new Uint8Array([27, 91, 77, 255]))
    const written = ptys[0]!.written[0] as unknown as Buffer
    expect(Buffer.isBuffer(written)).toBe(true)
    expect(Array.from(written)).toEqual([27, 91, 77, 255])
  })

  it('cerrar manda SIGHUP', () => {
    const { id } = manager.spawn({ cols: 80, rows: 24 })
    manager.kill(id)
    expect(ptys[0]!.killedWith).toEqual(['SIGHUP'])
  })

  it('disposeAll mata todos los PTY', () => {
    manager.spawn({ cols: 80, rows: 24 })
    manager.spawn({ cols: 80, rows: 24 })
    manager.disposeAll()
    expect(ptys.map((p) => p.killedWith)).toEqual([['SIGHUP'], ['SIGHUP']])
  })

  it('si spawn lanza, el error llega a quien llamó y no queda la consola registrada', () => {
    make(() => {
      throw new Error('posix_spawnp failed')
    })
    expect(() => manager.spawn({ cols: 80, rows: 24 })).toThrow('posix_spawnp failed')
    expect(manager.size).toBe(0)
  })

  it('cada consola recibe un nonce propio y se lo pasa a la shell', () => {
    const seen: string[] = []
    manager = new PtyManager({
      spawn: () => {
        const p = new FakePty()
        ptys.push(p)
        return p
      },
      send: () => {},
      envFor: (_cwd, nonce) => {
        seen.push(nonce)
        return { file: '/bin/zsh', args: ['-l'], env: {} }
      },
      resolveCwd: (cwd) => cwd ?? '/Users/ana'
    })
    const a = manager.spawn({ cols: 80, rows: 24 })
    const b = manager.spawn({ cols: 80, rows: 24 })
    expect(a.nonce).toMatch(/^[0-9a-f]{32}$/)
    expect(a.nonce).not.toBe(b.nonce)
    expect(seen).toEqual([a.nonce, b.nonce])
  })

  it('cuenta las consolas con un proceso en primer plano que no es la shell', () => {
    manager.spawn({ cols: 80, rows: 24 })
    manager.spawn({ cols: 80, rows: 24 })
    manager.spawn({ cols: 80, rows: 24 })
    ptys[1]!.process = 'vim'
    ptys[2]!.process = 'sleep'
    expect(manager.foregroundBusyCount()).toBe(2)
  })

  it('informa el proceso en primer plano', () => {
    const { id } = manager.spawn({ cols: 80, rows: 24 })
    ptys[0]!.process = 'vim'
    expect(manager.foregroundProcess(id)).toBe('vim')
    expect(manager.foregroundProcess('desconocido')).toBeNull()
  })
})
