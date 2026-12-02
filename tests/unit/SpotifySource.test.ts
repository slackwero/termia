import { describe, expect, it } from 'vitest'
import type { RunResult } from '../../src/main/exec/run'
import { SpotifySource } from '../../src/main/music/SpotifySource'

const SEP = '\u001f'
const ok = (stdout: string): RunResult => ({ code: 0, stdout, stderr: '', timedOut: false, canceled: false, error: null })
const fail = (stderr: string): RunResult => ({ code: 1, stdout: '', stderr, timedOut: false, canceled: false, error: null })
const playing = (pos: string) => ok(['playing', 'Mi Ranchito', 'Cardenales', '227000', pos].join(SEP))
const paused = (pos: string) => ok(['paused', 'Mi Ranchito', 'Cardenales', '227000', pos].join(SEP))

function setup(results: RunResult[]) {
  const scripts: string[] = []
  const timers: { ms: number; fn: () => void; canceled: boolean }[] = []
  let now = 0
  let changes = 0
  const queue = [...results]
  const source = new SpotifySource({
    run: async (_file, args) => {
      scripts.push(args[1] ?? '')
      return queue.shift() ?? ok('cerrado')
    },
    osascript: '/usr/bin/osascript',
    env: () => ({}),
    now: () => now,
    setTimer: (fn, ms) => {
      const t = { ms, fn, canceled: false }
      timers.push(t)
      return () => {
        t.canceled = true
      }
    },
    onChange: () => {
      changes++
    }
  })
  const flush = () => new Promise((r) => setTimeout(r, 0))
  const fire = async () => {
    const t = timers.filter((x) => !x.canceled).at(-1)!
    t.canceled = true
    t.fn()
    await flush()
  }
  return { source, scripts, timers, changes: () => changes, setNow: (n: number) => (now = n), flush, fire }
}

describe('SpotifySource', () => {
  it('al empezar lee una vez; si suena vuelve a leer en 1 s, si está en pausa o cerrado en 5 s', async () => {
    const s = setup([playing('61.4'), paused('62'), ok('cerrado')])
    s.source.start()
    await s.flush()
    expect(s.source.state()?.track).toMatchObject({ title: 'Mi Ranchito', positionMs: 61400, playing: true })
    expect(s.timers.at(-1)?.ms).toBe(1000)
    await s.fire()
    expect(s.timers.at(-1)?.ms).toBe(5000)
    await s.fire()
    expect(s.source.state()).toBeNull()
    expect(s.timers.at(-1)?.ms).toBe(5000)
  })

  it('todo guion revisa que Spotify esté corriendo, para no abrirlo nunca', async () => {
    const s = setup([playing('1'), ok(''), playing('1')])
    s.source.start()
    await s.flush()
    await s.source.command('next')
    for (const script of s.scripts) expect(script).toContain('if application id "com.spotify.client" is running then')
  })

  it('avisa solo si algo cambió: la posición que avanza al ritmo de la canción no cuenta', async () => {
    const s = setup([playing('10'), playing('11'), playing('100')])
    s.source.start()
    await s.flush()
    expect(s.changes()).toBe(1)
    s.setNow(1000)
    await s.fire()
    expect(s.changes()).toBe(1)
    s.setNow(2000)
    await s.fire()
    expect(s.changes()).toBe(2)
  })

  it('Spotify no instalado (el guion no compila): como cerrado, sin errores, y sigue mirando cada 5 s', async () => {
    const s = setup([fail('syntax error: Expected end of line but found identifier. (-2741)')])
    s.source.start()
    await s.flush()
    expect(s.source.state()).toBeNull()
    expect(s.source.denied()).toBe(false)
    expect(s.timers.at(-1)?.ms).toBe(5000)
  })

  it('permiso negado: lo informa, deja de preguntar y reintenta una sola vez al volver de Ajustes', async () => {
    const s = setup([fail('execution error: Not authorized to send Apple events to Spotify. (-1743)'), playing('5')])
    s.source.start()
    await s.flush()
    expect(s.source.denied()).toBe(true)
    expect(s.source.state()).toBeNull()
    expect(s.timers.filter((t) => !t.canceled)).toHaveLength(0)
    s.source.retryAfterPermission()
    await s.flush()
    expect(s.source.denied()).toBe(false)
    expect(s.source.state()?.track.positionMs).toBe(5000)
  })

  it('los comandos mandan su guion y después vuelven a leer', async () => {
    const s = setup([playing('1'), ok(''), playing('1')])
    s.source.start()
    await s.flush()
    await s.source.command('next')
    expect(s.scripts[1]).toContain('next track')
    expect(s.scripts[2]).toContain('player position')
    await s.source.command('toggle')
    expect(s.scripts[3]).toContain('playpause')
    await s.source.command('previous')
    expect(s.scripts.some((x) => x.includes('previous track'))).toBe(true)
  })

  it('seek manda la posición en segundos con tres decimales; un valor inválido no manda nada', async () => {
    const s = setup([playing('1'), ok(''), playing('61.4')])
    s.source.start()
    await s.flush()
    await s.source.seek(61400)
    expect(s.scripts[1]).toContain('set player position to 61.400')
    const before = s.scripts.length
    await s.source.seek(-1)
    await s.source.seek(Number.NaN)
    expect(s.scripts).toHaveLength(before)
  })

  it('stop cancela la próxima lectura', async () => {
    const s = setup([playing('1')])
    s.source.start()
    await s.flush()
    s.source.stop()
    expect(s.timers.every((t) => t.canceled)).toBe(true)
  })
})
