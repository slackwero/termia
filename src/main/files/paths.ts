import { lstat, realpath } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, normalize, sep } from 'node:path'

async function existe(ruta: string): Promise<boolean> {
  try {
    await lstat(ruta)
    return true
  } catch {
    return false
  }
}

function dentro(real: string, rootReal: string): boolean {
  return real === rootReal || real.startsWith(rootReal.endsWith(sep) ? rootReal : rootReal + sep)
}

// Resuelve `rel` dentro de `root` sin dejar que se escape (`..`, rutas absolutas
// o enlaces simbólicos). Si el destino no existe se comprueba su carpeta, para
// poder crear archivos nuevos. Devuelve null ante cualquier duda.
export async function resolveInside(
  root: string,
  rel: string,
): Promise<{ abs: string; real: string } | null> {
  if (typeof rel !== 'string' || rel.includes('\0') || isAbsolute(rel)) return null
  // Solo '/' separa: en macOS '\' es un carácter válido de un nombre, así que
  // `..\x` es un archivo de la raíz y no una subida.
  if (rel.split('/').includes('..')) return null
  const abs = normalize(join(root, rel))
  try {
    const rootReal = await realpath(root)
    let real: string
    if (await existe(abs)) {
      // Si existe pero realpath falla (bucle, enlace colgante) cae al catch.
      real = await realpath(abs)
    } else {
      real = join(await realpath(dirname(abs)), basename(abs))
    }
    return dentro(real, rootReal) ? { abs, real } : null
  } catch {
    return null
  }
}
