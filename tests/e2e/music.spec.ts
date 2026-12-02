import { test, expect, type Page } from '@playwright/test'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { closeApp, launchApp } from './helpers'

// La música de la barra superior, con un osascript y un adaptador del "Ahora
// suena" falsos: leen el estado de archivos en la carpeta personal de la prueba
// y anotan los comandos que reciben.
const ENV = {
  TERMIA_OSASCRIPT_BIN: resolve(__dirname, 'fixtures/fake-osascript.sh'),
  TERMIA_MEDIAREMOTE_BIN: resolve(__dirname, 'fixtures/fake-mediaremote.sh')
}
const SEP = '\u001f'
const YT_ID = 'com.google.Chrome.app.cinhimbnkkaeohfgghhklpknlkffjgod'

function spotify(state: 'playing' | 'paused', title = 'Mi Ranchito', artist = 'Cardenales', durationMs = 227000, position = '61.4'): string {
  return [state, title, artist, String(durationMs), position].join(SEP)
}

function ytPayload(o: { bundle?: string; playing?: boolean; title?: string } = {}): string {
  return JSON.stringify({
    bundleIdentifier: o.bundle ?? YT_ID,
    title: o.title ?? 'El Barrio',
    artist: 'Cardenales',
    durationMicros: 200_000_000,
    elapsedTimeMicros: 30_000_000,
    timestampEpochMicros: Date.now() * 1000,
    playing: o.playing ?? true
  })
}

async function launchWith(files: Record<string, string>) {
  return launchApp({
    env: ENV,
    prepare: ({ home }) => {
      for (const [name, content] of Object.entries(files)) writeFileSync(join(home, name), content)
    }
  })
}

const commands = (home: string, file = 'spotify-comandos.txt') =>
  existsSync(join(home, file)) ? readFileSync(join(home, file), 'utf8') : ''

// Las posiciones mandadas con «set player position to N», en segundos.
const seeks = (home: string) => [...commands(home).matchAll(/set player position to ([\d.]+)/g)].map((m) => Number(m[1]))

async function seekBox(win: Page) {
  const box = await win.getByTestId('music-seek').boundingBox()
  if (!box) throw new Error('sin barra del tiempo')
  return box
}

test('sin Spotify ni YouTube Music no se dibuja nada', async () => {
  const { app, win } = await launchWith({})
  try {
    await expect(win.getByTestId('limits')).toBeVisible()
    await win.waitForTimeout(800)
    await expect(win.getByTestId('music')).toHaveCount(0)
  } finally {
    await closeApp(app)
  }
})

test('con Spotify muestra los botones, el nombre con la app al pasar el mouse, los tiempos y el valor de la barra', async () => {
  const { app, win } = await launchWith({ 'spotify.txt': spotify('paused') })
  try {
    await expect(win.getByTestId('music')).toHaveAttribute('data-app', 'spotify')
    await expect(win.getByTestId('music-title')).toHaveText('Mi Ranchito · Cardenales')
    await expect(win.getByTestId('music-title')).toHaveAttribute('title', 'Mi Ranchito · Cardenales — Spotify')
    await expect(win.getByTestId('music-elapsed')).toHaveText('1:01')
    await expect(win.getByTestId('music-duration')).toHaveText('3:47')
    await expect(win.getByTestId('music-seek')).toHaveAttribute('aria-valuetext', '1:01 de 3:47')
    await expect(win.getByTestId('music-toggle')).toHaveAttribute('aria-pressed', 'false')
    for (const id of ['music-prev', 'music-toggle', 'music-next']) await expect(win.getByTestId(id)).toBeEnabled()
  } finally {
    await closeApp(app)
  }
})

test('cada botón manda su comando a Spotify', async () => {
  const { app, win, home } = await launchWith({ 'spotify.txt': spotify('paused') })
  try {
    await win.getByTestId('music-next').click()
    await expect.poll(() => commands(home)).toContain('to next track')
    await win.getByTestId('music-prev').click()
    await expect.poll(() => commands(home)).toContain('to previous track')
    await win.getByTestId('music-toggle').click()
    await expect.poll(() => commands(home)).toContain('to playpause')
  } finally {
    await closeApp(app)
  }
})

test('un clic en la barra salta a la posición proporcional', async () => {
  const { app, win, home } = await launchWith({ 'spotify.txt': spotify('paused') })
  try {
    const box = await seekBox(win)
    await win.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
    await expect.poll(() => seeks(home)).toHaveLength(1)
    expect(Math.abs(seeks(home)[0]! - 113.5)).toBeLessThan(1.5)
  } finally {
    await closeApp(app)
  }
})

test('arrastrar la barra mueve la canción una sola vez, al soltar', async () => {
  const { app, win, home } = await launchWith({ 'spotify.txt': spotify('paused') })
  try {
    const box = await seekBox(win)
    const y = box.y + box.height / 2
    await win.mouse.move(box.x + box.width * 0.2, y)
    await win.mouse.down()
    await win.mouse.move(box.x + box.width * 0.4, y, { steps: 4 })
    await win.mouse.move(box.x + box.width * 0.6, y, { steps: 4 })
    await win.waitForTimeout(300)
    expect(seeks(home)).toHaveLength(0)
    await win.mouse.up()
    await expect.poll(() => seeks(home)).toHaveLength(1)
    expect(Math.abs(seeks(home)[0]! - 227 * 0.6)).toBeLessThan(2)
  } finally {
    await closeApp(app)
  }
})

test('con el teclado, → en la barra avanza 5 s', async () => {
  const { app, win, home } = await launchWith({ 'spotify.txt': spotify('paused') })
  try {
    await win.getByTestId('music-seek').focus()
    await win.keyboard.press('ArrowRight')
    await expect.poll(() => seeks(home)).toEqual([66.4])
  } finally {
    await closeApp(app)
  }
})

test('el nombre largo se desplaza y el corto no', async () => {
  const largo = 'Una canción con un nombre larguísimo que no cabe en la franja'
  const { app, win, home } = await launchWith({ 'spotify.txt': spotify('paused', largo) })
  try {
    const text = win.getByTestId('music-title-text')
    await expect(text).toHaveAttribute('data-scrolling', 'true')
    expect(await text.evaluate((el) => getComputedStyle(el).animationName)).toBe('music-marquee')
    writeFileSync(join(home, 'spotify.txt'), spotify('paused', 'Corta', ''))
    await expect(text).toHaveAttribute('data-scrolling', 'false', { timeout: 8000 })
    expect(await text.evaluate((el) => getComputedStyle(el).animationName)).toBe('none')
  } finally {
    await closeApp(app)
  }
})

test('con Reducir movimiento, el nombre largo no se desplaza', async () => {
  const largo = 'Una canción con un nombre larguísimo que no cabe en la franja'
  const { app, win } = await launchWith({ 'spotify.txt': spotify('paused', largo) })
  try {
    await win.emulateMedia({ reducedMotion: 'reduce' })
    const text = win.getByTestId('music-title-text')
    await expect(text).toBeVisible()
    expect(await text.evaluate((el) => getComputedStyle(el).animationName)).toBe('none')
  } finally {
    await closeApp(app)
  }
})

test('YouTube Music sonando: los botones mandan send al adaptador', async () => {
  const { app, win, home } = await launchWith({ 'ytmusic.json': ytPayload() })
  try {
    await expect(win.getByTestId('music')).toHaveAttribute('data-app', 'youtube-music')
    await expect(win.getByTestId('music-title')).toHaveAttribute('title', 'El Barrio · Cardenales — YouTube Music')
    await win.getByTestId('music-next').click()
    await expect.poll(() => commands(home, 'ytmusic-comandos.txt')).toContain('send 4')
  } finally {
    await closeApp(app)
  }
})

test('YouTube Music con otra app en el Ahora suena queda desactivada y lo explica', async () => {
  const { app, win, home } = await launchWith({
    'ytmusic.json': ytPayload({ bundle: 'com.google.Chrome', title: 'Un tráiler' }),
    'ytmusic-app.json': `[${ytPayload({ playing: false })}]`
  })
  try {
    await expect(win.getByTestId('music')).toHaveAttribute('data-app', 'youtube-music')
    await expect(win.getByTestId('music-title')).toHaveText('El Barrio · Cardenales')
    const toggle = win.getByTestId('music-toggle')
    await expect(toggle).toBeDisabled()
    await expect(toggle).toHaveAttribute(
      'title',
      'Otra app tiene el audio de macOS. Dale play en YouTube Music para volver a controlarla desde aquí'
    )
    await expect(win.getByTestId('music-seek')).toHaveAttribute('aria-disabled', 'true')
    await toggle.click({ force: true })
    await win.waitForTimeout(500)
    expect(commands(home, 'ytmusic-comandos.txt')).toBe('')
  } finally {
    await closeApp(app)
  }
})

test('YouTube Music en pausa: la barra no se mueve y lo explica', async () => {
  const { app, win, home } = await launchWith({ 'ytmusic.json': ytPayload({ playing: false }) })
  try {
    const seek = win.getByTestId('music-seek')
    await expect(seek).toHaveAttribute('aria-disabled', 'true')
    await expect(seek).toHaveAttribute('title', 'Dale play para mover la canción')
    await expect(win.getByTestId('music-toggle')).toBeEnabled()
    const box = await seekBox(win)
    await win.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
    await win.waitForTimeout(500)
    expect(commands(home, 'ytmusic-comandos.txt')).not.toContain('seek')
  } finally {
    await closeApp(app)
  }
})

test('Spotify sin permiso muestra el aviso', async () => {
  const { app, win } = await launchWith({ 'spotify-denegado': '' })
  try {
    await expect(win.getByTestId('music-permission')).toHaveText('Spotify sin permiso')
    await expect(win.getByTestId('music')).toHaveCount(0)
  } finally {
    await closeApp(app)
  }
})

test('en una ventana de 720 px la música no tapa los límites ni el título, y los botones siguen', async () => {
  const { app, win } = await launchWith({ 'spotify.txt': spotify('paused') })
  try {
    await expect(win.getByTestId('music')).toBeVisible()
    // La barra lateral viene abierta; se abre también el panel de herramientas.
    await win.getByTestId('toggle-tools').click()
    for (const width of [1400, 1000, 860, 720]) {
      await app.evaluate(({ BrowserWindow }, w) => BrowserWindow.getAllWindows()[0]?.setSize(w, 600), width)
      await expect.poll(() => win.evaluate(() => window.innerWidth)).toBe(width)
      await win.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))))
      const r = await win.evaluate(() => {
        const box = (sel: string) => document.querySelector(sel)?.getBoundingClientRect() ?? null
        const music = box('[data-testid="music"]')!
        const limits = box('[data-testid="limits"]')!
        const brand = box('.brand')!
        const shown = (id: string) => {
          const el = document.querySelector<HTMLElement>(`[data-testid="${id}"]`)
          if (!el || el.offsetParent === null) return false
          const b = el.getBoundingClientRect()
          return b.width > 0 && b.left >= music.left - 0.5 && b.right <= music.right + 0.5
        }
        const cut = [...document.querySelectorAll<HTMLElement>('[data-testid="music"] > *')].some((el) => {
          if (el.offsetParent === null) return false
          const b = el.getBoundingClientRect()
          return b.right > limits.left + 0.5
        })
        return {
          overlapsLimits: music.right > limits.left + 0.5 && music.bottom > limits.top && music.top < limits.bottom,
          overlapsBrand: music.left < brand.right - 0.5,
          cut,
          toggle: shown('music-toggle'),
          elapsed: shown('music-elapsed'),
          duration: shown('music-duration'),
          seek: shown('music-seek'),
          title: shown('music-title'),
          fit: document.querySelector('[data-testid="music"]')?.getAttribute('data-fit')
        }
      })
      const at = `con ${width} px (${r.fit})`
      expect(r.overlapsLimits, at).toBe(false)
      expect(r.overlapsBrand, at).toBe(false)
      expect(r.cut, at).toBe(false)
      expect(r.toggle, at).toBe(true)
      // El orden fijo: tiempos, barra y nombre.
      expect(r.elapsed, at).toBe(r.duration)
      if (r.seek) expect(r.title, at).toBe(true)
      if (r.elapsed) expect(r.seek, at).toBe(true)
    }
  } finally {
    await closeApp(app)
  }
})
