import { mkdirSync, renameSync, writeFileSync } from 'node:fs'
import { mkdir, readFile, rename, stat, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'

const MAX_BYTES = 1_000_000

// Lee un JSON de configuración. Si no existe, devuelve `fallback`. Si está
// dañado, no tiene el formato esperado o es demasiado grande, lo aparta como
// <archivo>.bak (para no perderlo) y devuelve `fallback`.
export async function readJson<T>(file: string, isValid: (x: unknown) => x is T, fallback: T): Promise<T> {
  let text: string
  try {
    const info = await stat(file)
    if (info.size > MAX_BYTES) {
      await setAside(file)
      return fallback
    }
    text = await readFile(file, 'utf8')
  } catch {
    return fallback
  }
  try {
    const parsed: unknown = JSON.parse(text)
    if (isValid(parsed)) return parsed
  } catch {
    // Cae al apartado de abajo.
  }
  await setAside(file)
  return fallback
}

async function setAside(file: string): Promise<void> {
  try {
    await rename(file, `${file}.bak`)
  } catch {
    // Si no se puede apartar, la próxima escritura lo reemplaza.
  }
}

// Escribe en un archivo temporal y lo renombra: quien lea nunca ve un archivo a medias.
export async function writeJsonAtomic(file: string, data: unknown): Promise<void> {
  await mkdir(dirname(file), { recursive: true })
  const tmp = `${file}.tmp`
  await writeFile(tmp, `${JSON.stringify(data, null, 2)}\n`, 'utf8')
  await rename(tmp, file)
}

// Lo mismo, síncrono: para guardar algo justo antes de que la app salga.
export function writeJsonAtomicSync(file: string, data: unknown): void {
  mkdirSync(dirname(file), { recursive: true })
  const tmp = `${file}.tmp`
  writeFileSync(tmp, `${JSON.stringify(data, null, 2)}\n`, 'utf8')
  renameSync(tmp, file)
}
