import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { NO_MUSIC, trackKey, type MusicCommand, type MusicSnapshot, type SourceState } from '../../../../shared/music'
import { formatTrackTime, musicFit, positionAt, type MusicFit } from './musicFormat'

const APP_NAMES: Record<SourceState['app'], string> = { spotify: 'Spotify', 'youtube-music': 'YouTube Music' }
const NOT_NOW_PLAYING = 'Otra app tiene el audio de macOS. Dale play en YouTube Music para volver a controlarla desde aquí'
const PAUSED_NO_SEEK = 'Dale play para mover la canción'
const KEY_STEP_MS = 5000
const TICK_MS = 250
// Lo que se muestra tras mover la canción, hasta que llega la lectura nueva.
const PENDING_MS = 3000
// Velocidad del nombre que se desplaza, más una pausa al inicio y al final de cada vuelta.
const MARQUEE_PX_PER_S = 25
const MARQUEE_PAUSE_S = 4

function useMusic(): MusicSnapshot {
  const [snapshot, setSnapshot] = useState<MusicSnapshot>(NO_MUSIC)
  useEffect(() => {
    let alive = true
    void window.termia.music.get().then((s) => {
      if (alive) setSnapshot(s)
    })
    const off = window.termia.music.onChange(setSnapshot)
    return () => {
      alive = false
      off()
    }
  }, [])
  return snapshot
}

// Qué cabe según el ancho del espacio de la música en la barra superior.
function useFit(ref: React.RefObject<HTMLElement | null>): MusicFit {
  const [fit, setFit] = useState<MusicFit>('completo')
  useLayoutEffect(() => {
    const slot = ref.current?.parentElement
    if (!slot) return
    const measure = () => setFit(musicFit(slot.clientWidth))
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(slot)
    return () => observer.disconnect()
  }, [ref])
  return fit
}

// La hora, redibujada cada 250 ms solo mientras suena.
function useNow(active: boolean): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    setNow(Date.now())
    if (!active) return
    const tick = setInterval(() => setNow(Date.now()), TICK_MS)
    return () => clearInterval(tick)
  }, [active])
  return now
}

function Icon(p: { kind: 'prev' | 'play' | 'pause' | 'next' }): React.JSX.Element {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
      {p.kind === 'prev' && <path d="M3 3h1.6v10H3zM14 3v10L5.5 8z" />}
      {p.kind === 'next' && <path d="M11.4 3H13v10h-1.6zM2 3v10l8.5-5z" />}
      {p.kind === 'play' && <path d="M4 2.5v11l9.5-5.5z" />}
      {p.kind === 'pause' && <path d="M3.5 2.5h3v11h-3zM9.5 2.5h3v11h-3z" />}
    </svg>
  )
}

// El nombre en una franja fija: si no cabe, se desplaza solo (salvo con
// «Reducir movimiento», que lo corta con «…»).
function Title(p: { label: string; full: string }): React.JSX.Element {
  const boxRef = useRef<HTMLDivElement>(null)
  const textRef = useRef<HTMLSpanElement>(null)
  const [overflow, setOverflow] = useState(0)
  useLayoutEffect(() => {
    const box = boxRef.current
    const text = textRef.current
    if (!box || !text) return
    const measure = () => {
      const o = text.scrollWidth - box.clientWidth
      setOverflow(o > 1 ? o : 0)
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(box)
    observer.observe(text)
    return () => observer.disconnect()
  }, [p.label])
  const style =
    overflow > 0
      ? ({
          '--music-overflow': `${overflow}px`,
          '--music-duration': `${(overflow / MARQUEE_PX_PER_S + MARQUEE_PAUSE_S).toFixed(1)}s`
        } as CSSProperties)
      : undefined
  return (
    <div ref={boxRef} className="music__title" data-testid="music-title" title={p.full}>
      <span ref={textRef} className="music__title-text" data-testid="music-title-text" data-scrolling={overflow > 0 ? 'true' : 'false'} style={style}>
        {p.label}
      </span>
    </div>
  )
}

function Player(p: { source: SourceState }): React.JSX.Element {
  const { app, track, controllable } = p.source
  const now = useNow(track.playing)
  const key = trackKey(track)
  const seekRef = useRef<HTMLDivElement>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  const fit = useFit(rootRef)
  // Mientras se arrastra: la fracción y la canción con la que empezó.
  const dragRef = useRef<{ key: string; fraction: number } | null>(null)
  const [drag, setDrag] = useState<number | null>(null)
  const [pending, setPending] = useState<{ key: string; positionMs: number } | null>(null)

  // Una lectura nueva (o la canción que cambia) reemplaza lo que se mostró al mover.
  useEffect(() => setPending(null), [key, track.positionMs, track.at, track.playing])
  useEffect(() => {
    if (!pending) return
    const t = setTimeout(() => setPending(null), PENDING_MS)
    return () => clearTimeout(t)
  }, [pending])

  const seekEnabled = controllable && (track.playing || p.source.canSeekWhilePaused)
  const position =
    drag !== null ? drag * track.durationMs : pending && pending.key === key ? pending.positionMs : positionAt(track, now)
  const fraction = track.durationMs > 0 ? position / track.durationMs : 0

  const send = (command: MusicCommand) => {
    void window.termia.music.command({ app, command }).catch(() => {})
  }
  const seekTo = (positionMs: number, forKey: string) => {
    const ms = Math.round(Math.min(Math.max(0, positionMs), track.durationMs))
    setPending({ key: forKey, positionMs: ms })
    void window.termia.music.seek({ app, trackKey: forKey, positionMs: ms }).catch(() => {})
  }
  const fractionAt = (clientX: number): number => {
    const r = seekRef.current?.getBoundingClientRect()
    if (!r || r.width <= 0) return 0
    return Math.min(Math.max((clientX - r.left) / r.width, 0), 1)
  }

  const label = track.artist ? `${track.title} · ${track.artist}` : track.title
  const buttonsTitle = controllable ? undefined : NOT_NOW_PLAYING
  const seekTitle = !controllable ? NOT_NOW_PLAYING : seekEnabled ? undefined : PAUSED_NO_SEEK
  const elapsed = formatTrackTime(position)
  const total = formatTrackTime(track.durationMs)

  return (
    <div ref={rootRef} className="music" data-testid="music" data-app={app} data-fit={fit}>
      <div className="music__buttons">
        <button type="button" className="music__button" data-testid="music-prev" aria-label="Anterior" title={buttonsTitle ?? 'Anterior'} disabled={!controllable} onClick={() => send('previous')}>
          <Icon kind="prev" />
        </button>
        <button
          type="button"
          className="music__button"
          data-testid="music-toggle"
          aria-label={track.playing ? 'Pausar' : 'Reproducir'}
          aria-pressed={track.playing}
          title={buttonsTitle ?? (track.playing ? 'Pausar' : 'Reproducir')}
          disabled={!controllable}
          onClick={() => send('toggle')}
        >
          <Icon kind={track.playing ? 'pause' : 'play'} />
        </button>
        <button type="button" className="music__button" data-testid="music-next" aria-label="Siguiente" title={buttonsTitle ?? 'Siguiente'} disabled={!controllable} onClick={() => send('next')}>
          <Icon kind="next" />
        </button>
      </div>
      <Title label={label} full={`${label} — ${APP_NAMES[app]}`} />
      <span className="music__time" data-testid="music-elapsed">
        {elapsed}
      </span>
      <div
        ref={seekRef}
        className="music__seek"
        data-testid="music-seek"
        role="slider"
        tabIndex={seekEnabled ? 0 : -1}
        aria-label="Posición de la canción"
        aria-valuemin={0}
        aria-valuemax={Math.round(track.durationMs / 1000)}
        aria-valuenow={Math.round(position / 1000)}
        aria-valuetext={`${elapsed} de ${total}`}
        aria-disabled={seekEnabled ? undefined : 'true'}
        data-dragging={drag !== null ? 'true' : undefined}
        title={seekTitle}
        onPointerDown={(e) => {
          if (!seekEnabled || e.button !== 0) return
          e.currentTarget.setPointerCapture(e.pointerId)
          dragRef.current = { key, fraction: fractionAt(e.clientX) }
          setDrag(dragRef.current.fraction)
        }}
        onPointerMove={(e) => {
          if (!dragRef.current) return
          dragRef.current.fraction = fractionAt(e.clientX)
          setDrag(dragRef.current.fraction)
        }}
        onPointerUp={(e) => {
          const d = dragRef.current
          if (!d) return
          dragRef.current = null
          setDrag(null)
          // La canción salta al soltar, no en cada movimiento.
          seekTo(fractionAt(e.clientX) * track.durationMs, d.key)
        }}
        onPointerCancel={() => {
          dragRef.current = null
          setDrag(null)
        }}
        onKeyDown={(e) => {
          if (!seekEnabled) return
          if (e.key === 'ArrowRight') seekTo(position + KEY_STEP_MS, key)
          else if (e.key === 'ArrowLeft') seekTo(position - KEY_STEP_MS, key)
          else return
          e.preventDefault()
        }}
      >
        <span className="music__track">
          <span className="music__fill" style={{ width: `${fraction * 100}%` }} />
          <span className="music__knob" style={{ left: `${fraction * 100}%` }} />
        </span>
      </div>
      <span className="music__time" data-testid="music-duration">
        {total}
      </span>
    </div>
  )
}

// La música de la barra superior: lo que suena en Spotify o YouTube Music, con
// sus controles. Sin ninguna de las dos abiertas, no se dibuja nada.
export function MusicBar(): React.JSX.Element | null {
  const snapshot = useMusic()
  if (snapshot.shown) return <Player key={snapshot.shown.app} source={snapshot.shown} />
  if (!snapshot.spotifyDenied) return null
  return (
    <button
      type="button"
      className="music__permission"
      data-testid="music-permission"
      title="Abrir Ajustes del Sistema › Privacidad y seguridad › Automatización"
      onClick={() => window.termia.music.openPermissions()}
    >
      Spotify sin permiso
    </button>
  )
}
