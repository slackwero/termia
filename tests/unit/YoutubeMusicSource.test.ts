import { describe, expect, it } from 'vitest'
import type { RunResult } from '../../src/main/exec/run'
import { YoutubeMusicSource, spawnLineStream, type StreamHandle } from '../../src/main/music/YoutubeMusicSource'
import { YOUTUBE_MUSIC_BUNDLE_ID } from '../../src/shared/music'

const ok = (stdout: string): RunResult => ({ code: 0, stdout, stderr: '', timedOut: false, canceled: false, error: null })
const code1: RunResult = { code: 1, stdout: '', stderr: 'no', timedOut: false, canceled: false, error: null }

const YT = {
  bundleIdentifier: YOUTUBE_MUSIC_BUNDLE_ID,
  title: 'Mi Ranchito',
  artist: 'Cardenales',
  durationMicros: 227_000_000,
  elapsedTimeMicros: 61_400_000,
  timestampEpochMicros: 1_000_000,
  playing: true
}
const CHROME = { ...YT, bundleIdentifier: 'com.google.Chrome', title: 'Un tráiler' }
const line = (payload: object) => JSON.stringify({ type: 'data', diff: false, payload })

function setup(o: { test?: RunResult; nowPlaying?: object; byBundle?: object[] } = {}) {
  const calls: string[][] = []
  const streams: { args: string[]; lines: (l: string) => void; exit: (c: number | null) => void; killed: boolean }[] = []
  const timers: { ms: number; fn: () => void; canceled: boolean }[] = []
  let changes = 0
  let now = 0
  const state = { nowPlaying: o.nowPlaying ?? YT, byBundle: o.byBundle ?? [] }
  const source = new YoutubeMusicSource({
    adapter: { file: '/usr/bin/perl', prefix: ['adapter.pl', 'Adapter.framework'] },
    testClient: 'Client',
    run: async (_file, args) => {
      calls.push(args)
      const fn = args[2] === 'Client' ? args[3] : args[2]
      if (fn === 'test') return o.test ?? ok('')
      if (fn === 'get' && args.some((a) => a.startsWith('--bundle-id='))) return ok(JSON.stringify(state.byBundle))
      if (fn === 'get') return ok(JSON.stringify(state.nowPlaying))
      return ok('')
    },
    spawnStream: (_file, args): StreamHandle => {
      const s = { args, lines: (_l: string) => {}, exit: (_c: number | null) => {}, killed: false }
      streams.push(s)
      return {
        onLine: (cb) => (s.lines = cb),
        onExit: (cb) => (s.exit = cb),
        kill: () => (s.killed = true)
      }
    },
    env: () => ({}),
    now: () => now,
    setTimer: (fn, ms) => {
      const t = { ms, fn, canceled: false }
      timers.push(t)
      return () => (t.canceled = true)
    },
    onChange: () => changes++
  })
  const flush = () => new Promise((r) => setTimeout(r, 0))
  const live = () => timers.filter((t) => !t.canceled)
  const fireLast = () => {
    const t = live().at(-1)!
    t.canceled = true
    t.fn()
  }
  return { source, calls, streams, timers, live, state, flush, fireLast, setNow: (n: number) => (now = n), changes: () => changes }
}

describe('YoutubeMusicSource', () => {
  it('si el test del adaptador falla, no lanza el stream y no muestra nada', async () => {
    const s = setup({ test: code1 })
    await s.source.start()
    expect(s.streams).toHaveLength(0)
    expect(s.source.state()).toBeNull()
  })

  it('con el test en 0 lanza el stream con el estado completo en cada línea, sin carátula y en microsegundos', async () => {
    const s = setup()
    await s.source.start()
    expect(s.calls[0]).toEqual(['adapter.pl', 'Adapter.framework', 'Client', 'test'])
    expect(s.streams[0]?.args).toEqual(['adapter.pl', 'Adapter.framework', 'stream', '--no-diff', '--no-artwork', '--micros', '--debounce=200'])
  })

  it('una línea de YouTube Music muestra la canción, controlable y sin mover en pausa', async () => {
    const s = setup()
    await s.source.start()
    s.streams[0]!.lines(line(YT))
    expect(s.source.state()).toMatchObject({ app: 'youtube-music', controllable: true, canSeekWhilePaused: false })
    expect(s.source.state()?.track).toMatchObject({ title: 'Mi Ranchito', positionMs: 61400 })
    expect(s.changes()).toBe(1)
  })

  it('si otra app toma el Ahora suena, lee YouTube Music por su identificador cada 5 s y la deja sin control; con la lista vacía desaparece', async () => {
    const s = setup({ byBundle: [YT] })
    await s.source.start()
    s.streams[0]!.lines(line(YT))
    s.streams[0]!.lines(line(CHROME))
    await s.flush()
    expect(s.calls.at(-1)).toEqual(['adapter.pl', 'Adapter.framework', 'get', `--bundle-id=${YOUTUBE_MUSIC_BUNDLE_ID}`, '--no-artwork', '--micros'])
    expect(s.source.nowPlayingIsOther()).toBe(true)
    expect(s.source.state()).toMatchObject({ controllable: false })
    expect(s.live().at(-1)?.ms).toBe(5000)
    s.state.byBundle = []
    const t = s.live().at(-1)!
    t.canceled = true
    t.fn()
    await s.flush()
    expect(s.source.state()).toBeNull()
    // Vuelve YouTube Music al Ahora suena: deja de consultar.
    s.streams[0]!.lines(line(YT))
    expect(s.source.state()).toMatchObject({ controllable: true })
    expect(s.live()).toHaveLength(0)
  })

  it('varias líneas seguidas de otra app no lanzan consultas en paralelo', async () => {
    const s = setup({ byBundle: [YT] })
    await s.source.start()
    s.streams[0]!.lines(line(CHROME))
    s.streams[0]!.lines(line({ ...CHROME, elapsedTimeMicros: 2_000_000 }))
    s.streams[0]!.lines(line({ ...CHROME, elapsedTimeMicros: 3_000_000 }))
    await s.flush()
    s.streams[0]!.lines(line({ ...CHROME, elapsedTimeMicros: 4_000_000 }))
    await s.flush()
    expect(s.calls.filter((c) => c.some((a) => a.startsWith('--bundle-id=')))).toHaveLength(1)
  })

  it('nunca manda un comando si el Ahora suena no es YouTube Music en ese momento', async () => {
    const s = setup({ nowPlaying: CHROME })
    await s.source.start()
    s.streams[0]!.lines(line(YT))
    expect(await s.source.command('toggle')).toBe(false)
    expect(await s.source.seek(1000)).toBe(false)
    expect(s.calls.some((c) => c.includes('send') || c.includes('seek'))).toBe(false)
  })

  it('con YouTube Music en el Ahora suena manda send 2, 4 y 5, y seek en microsegundos', async () => {
    const s = setup()
    await s.source.start()
    s.streams[0]!.lines(line(YT))
    expect(await s.source.command('toggle')).toBe(true)
    expect(s.calls.at(-1)).toEqual(['adapter.pl', 'Adapter.framework', 'send', '2'])
    await s.source.command('next')
    expect(s.calls.at(-1)).toEqual(['adapter.pl', 'Adapter.framework', 'send', '4'])
    await s.source.command('previous')
    expect(s.calls.at(-1)).toEqual(['adapter.pl', 'Adapter.framework', 'send', '5'])
    expect(await s.source.seek(61400)).toBe(true)
    expect(s.calls.at(-1)).toEqual(['adapter.pl', 'Adapter.framework', 'seek', '61400000'])
    expect(await s.source.seek(-5)).toBe(false)
  })

  it('si el stream muere se reinicia a 1, 2, 4 s… y tras 5 caídas seguidas se rinde y no muestra nada', async () => {
    const s = setup()
    await s.source.start()
    s.streams[0]!.lines(line(YT))
    const delays: number[] = []
    for (let i = 0; i < 4; i++) {
      s.streams.at(-1)!.exit(1)
      const t = s.live().at(-1)!
      delays.push(t.ms)
      t.canceled = true
      t.fn()
    }
    expect(delays).toEqual([1000, 2000, 4000, 8000])
    expect(s.streams).toHaveLength(5)
    s.streams.at(-1)!.exit(1)
    expect(s.live()).toHaveLength(0)
    expect(s.streams).toHaveLength(5)
    expect(s.source.state()).toBeNull()
  })

  it('un stream que imprime su primera línea y se cae enseguida también cuenta para el tope de 5', async () => {
    // El adaptador real imprime una línea apenas arranca, aunque nada suene.
    const s = setup()
    await s.source.start()
    const delays: number[] = []
    for (let i = 0; i < 4; i++) {
      s.streams.at(-1)!.lines(line(YT))
      s.streams.at(-1)!.exit(1)
      delays.push(s.live().at(-1)!.ms)
      s.fireLast()
    }
    expect(delays).toEqual([1000, 2000, 4000, 8000])
    s.streams.at(-1)!.lines(line(YT))
    s.streams.at(-1)!.exit(1)
    expect(s.live()).toHaveLength(0)
    expect(s.streams).toHaveLength(5)
  })

  it('un stream que vivió al menos un minuto vuelve a empezar la cuenta de caídas', async () => {
    const s = setup()
    await s.source.start()
    s.streams.at(-1)!.exit(1)
    s.fireLast()
    s.streams.at(-1)!.exit(1)
    expect(s.live().at(-1)?.ms).toBe(2000)
    s.fireLast()
    s.setNow(60_000)
    s.streams.at(-1)!.exit(1)
    expect(s.live().at(-1)?.ms).toBe(1000)
  })

  it('una carrera entre consultas por identificador no deja dos cadenas ni la consulta trabada', async () => {
    const s = setup({ byBundle: [YT] })
    await s.source.start()
    s.streams[0]!.lines(line(CHROME))
    s.streams[0]!.lines(line(YT))
    s.streams[0]!.lines(line(CHROME))
    await s.flush()
    expect(s.live()).toHaveLength(1)
    s.streams[0]!.lines(line(YT))
    for (const t of [...s.timers]) if (!t.canceled) t.fn()
    await s.flush()
    const before = s.calls.filter((c) => c.some((a) => a.startsWith('--bundle-id='))).length
    s.streams[0]!.lines(line(CHROME))
    await s.flush()
    expect(s.calls.filter((c) => c.some((a) => a.startsWith('--bundle-id=')))).toHaveLength(before + 1)
  })

  it('apagar y volver a encender mientras corre el test del arranque deja un solo stream', async () => {
    const s = setup()
    const first = s.source.start()
    s.source.stop()
    const second = s.source.start()
    await Promise.all([first, second])
    expect(s.streams).toHaveLength(1)
  })

  it('stop mata el stream y cancela lo pendiente', async () => {
    const s = setup({ byBundle: [YT] })
    await s.source.start()
    s.streams[0]!.lines(line(CHROME))
    await s.flush()
    s.source.stop()
    expect(s.streams[0]!.killed).toBe(true)
    expect(s.live()).toHaveLength(0)
  })
})

describe('spawnLineStream', () => {
  it('entrega cada línea de la salida y avisa al terminar', async () => {
    const lines: string[] = []
    const code = await new Promise<number | null>((resolve) => {
      const h = spawnLineStream('/bin/sh', ['-c', 'echo uno; printf "dos\\ntr"; echo es'], {})
      h.onLine((l) => lines.push(l))
      h.onExit(resolve)
    })
    expect(lines).toEqual(['uno', 'dos', 'tres'])
    expect(code).toBe(0)
  })
  it('kill termina aunque el proceso ignore SIGTERM (el adaptador lo ignora mientras arranca)', async () => {
    const h = spawnLineStream('/usr/bin/perl', ['-e', '$SIG{TERM} = "IGNORE"; $| = 1; print "listo\\n"; sleep 30'], {})
    const ready = new Promise<void>((resolve) => h.onLine(() => resolve()))
    const done = new Promise<number | null>((resolve) => h.onExit(resolve))
    await ready
    h.kill()
    const winner = await Promise.race([done.then(() => 'terminó'), new Promise((r) => setTimeout(() => r('sigue vivo'), 2000))])
    expect(winner).toBe('terminó')
  })

  it('kill termina el proceso', async () => {
    const h = spawnLineStream('/bin/sleep', ['30'], {})
    const done = new Promise<number | null>((resolve) => h.onExit(resolve))
    h.kill()
    await expect(done).resolves.not.toBe(0)
  })
})
