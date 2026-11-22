// Genera el ícono de la barra de menú (plantilla de macOS: negro con transparencia).
// Un prompt «>_» sobre un rectángulo redondeado, con 1,5 px de trazo en 18 px.
// Sin dependencias: dibuja por distancia a las figuras y escribe el PNG con zlib.
import { deflateSync } from 'node:zlib'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'resources', 'tray')
const SAMPLES = 4

function distSegment(px, py, ax, ay, bx, by) {
  const dx = bx - ax
  const dy = by - ay
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)))
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy))
}

// Distancia a la silueta de un rectángulo redondeado (negativa adentro).
function distRoundRect(px, py, x0, y0, x1, y1, r) {
  const cx = (x0 + x1) / 2
  const cy = (y0 + y1) / 2
  const qx = Math.abs(px - cx) - ((x1 - x0) / 2 - r)
  const qy = Math.abs(py - cy) - ((y1 - y0) / 2 - r)
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r
}

// Coordenadas en un lienzo de 18 unidades; `scale` lo lleva a 18 o 36 px.
function covered(x, y) {
  const half = 0.75 // trazo de 1,5
  const frame = Math.abs(distRoundRect(x, y, 1.5, 3, 16.5, 15, 2.5)) <= half
  const chevron =
    distSegment(x, y, 5, 6.6, 8, 9) <= half || distSegment(x, y, 8, 9, 5, 11.4) <= half
  const underscore = distSegment(x, y, 9.8, 11.6, 13, 11.6) <= half
  return frame || chevron || underscore
}

function crc32(buf) {
  let c
  let crc = 0xffffffff
  for (const byte of buf) {
    c = (crc ^ byte) & 0xff
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    crc = (crc >>> 8) ^ c
  }
  return (crc ^ 0xffffffff) >>> 0
}

function chunk(type, data) {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length)
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(body))
  return Buffer.concat([len, body, crc])
}

function png(size) {
  const scale = size / 18
  const rows = []
  for (let py = 0; py < size; py++) {
    const row = Buffer.alloc(1 + size * 4) // filtro 0 + RGBA
    for (let px = 0; px < size; px++) {
      let hits = 0
      for (let sy = 0; sy < SAMPLES; sy++)
        for (let sx = 0; sx < SAMPLES; sx++)
          if (covered((px + (sx + 0.5) / SAMPLES) / scale, (py + (sy + 0.5) / SAMPLES) / scale)) hits++
      row[1 + px * 4 + 3] = Math.round((hits / (SAMPLES * SAMPLES)) * 255)
    }
    rows.push(row)
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(size, 0)
  header.writeUInt32BE(size, 4)
  header[8] = 8 // 8 bits por canal
  header[9] = 6 // RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(Buffer.concat(rows))),
    chunk('IEND', Buffer.alloc(0))
  ])
}

mkdirSync(OUT, { recursive: true })
writeFileSync(join(OUT, 'trayTemplate.png'), png(18))
writeFileSync(join(OUT, 'trayTemplate@2x.png'), png(36))
console.log('Íconos escritos en', OUT)
