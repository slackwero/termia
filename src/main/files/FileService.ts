import { createHash, randomBytes } from 'node:crypto'
import { constants, type Dirent, type Stats } from 'node:fs'
import { access, lstat, open, readdir, readFile, realpath, rename, stat, unlink, type FileHandle } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import type { DirEntry, DirListing, FileRead, FileWrite } from '../../shared/files'
import { MAX_EDIT_BYTES } from '../../shared/files'
import type { runCommand } from '../exec/run'
import { resolveInside } from './paths'
import type { RootRegistry } from './RootRegistry'

const GIT_TIMEOUT_MS = 3000
// Cuántos bytes se revisan en busca de un byte nulo para decidir si es binario.
const BINARY_SNIFF_BYTES = 8192

export interface FileServiceDeps {
  roots: RootRegistry
  gitIgnored: (root: string, relDir: string, names: string[]) => Promise<Set<string>>
  // Solo para las pruebas: permiten forzar un fallo del renombrado o del cambio
  // de dueño, y simular un disco lleno al escribir en su lugar.
  rename?: typeof rename
  chown?: (fh: FileHandle, uid: number, gid: number) => Promise<void>
  openInPlace?: (path: string) => Promise<FileHandle>
}

export const hashOf = (data: Buffer): string => createHash('sha256').update(data).digest('hex')

const decoder = (): TextDecoder => new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })

const codeOf = (e: unknown): string | undefined => (e as NodeJS.ErrnoException | null)?.code

// El archivo no está: no existe, o una parte de la ruta es un archivo y no una carpeta.
function noExiste(e: unknown): boolean {
  const code = codeOf(e)
  return code === 'ENOENT' || code === 'ENOTDIR'
}

const CHUNK_BYTES = 64 * 1024

// Hash de un archivo abierto, leído por partes desde el principio: el del disco
// puede ser enorme (otro programa lo reemplazó) y no hace falta tenerlo entero
// en memoria para saber que no es el que se leyó.
async function hashOfHandle(fh: FileHandle): Promise<string> {
  const h = createHash('sha256')
  const buf = Buffer.allocUnsafe(CHUNK_BYTES)
  for (let pos = 0; ; ) {
    const { bytesRead } = await fh.read(buf, 0, buf.length, pos)
    if (bytesRead === 0) return h.digest('hex')
    h.update(buf.subarray(0, bytesRead))
    pos += bytesRead
  }
}

async function hashOfFile(path: string): Promise<string> {
  const fh = await open(path, 'r')
  try {
    return await hashOfHandle(fh)
  } finally {
    await fh.close()
  }
}

// El hash que la vigilancia compara con el último conocido de un archivo
// abierto, o null si ya no existe. Si existe pero no se puede leer (perdió el
// permiso, un error de disco), lanza: la vigilancia no avisa nada, porque
// decir «ya no existe» sería falso y ⌘S no lo «volvería a crear».
export async function watchedFileHash(root: string, rel: string): Promise<string | null> {
  const target = await resolveInside(root, rel)
  if (!target) return null
  try {
    const st = await stat(target.real)
    if (!st.isFile()) return null
    // Un archivo que el editor no abre no se lee entero: basta con detectar que cambió.
    if (st.size > MAX_EDIT_BYTES) return hashOf(Buffer.from(`${st.size}:${st.mtimeMs}`))
    return hashOf(await readFile(target.real))
  } catch (e) {
    if (noExiste(e)) return null
    throw e
  }
}

// Escribe `data[from, to)` en esas mismas posiciones del archivo (por omisión, todo).
async function writeRange(fh: FileHandle, data: Buffer, from = 0, to = data.length): Promise<void> {
  for (let off = from; off < to; ) {
    const { bytesWritten } = await fh.write(data, off, to - off, off)
    off += bytesWritten
  }
}

async function writable(path: string): Promise<boolean> {
  try {
    await access(path, constants.W_OK)
    return true
  } catch {
    return false
  }
}

// Conservar el dueño y el grupo es un intento: si no se puede, por el motivo que
// sea (EPERM con un archivo de otro usuario, ENOTSUP o EINVAL en un volumen de
// red o exFAT, EROFS…), se guarda igual. Guardar nunca falla por esto.
async function conservarDueño(intento: Promise<void>): Promise<void> {
  try {
    await intento
  } catch {
    // Se queda con el dueño y el grupo del temporal.
  }
}

// Qué nombres de una carpeta ignora git. Fuera de un repositorio, o si git
// falla, devuelve un conjunto vacío. Como al leer el estado de git, nunca
// ejecuta lo que configure el repo (su fsmonitor) ni toma bloqueos opcionales:
// el repo puede venir de otro. `env` es el entorno de los programas externos.
export async function gitIgnoredNames(
  run: typeof runCommand,
  root: string,
  relDir: string,
  names: string[],
  env?: Record<string, string>,
): Promise<Set<string>> {
  if (names.length === 0) return new Set()
  const prefijo = relDir === '' ? '' : relDir.replace(/\/+$/, '') + '/'
  const args = ['--no-optional-locks', '-c', 'core.fsmonitor=false', '-C', root, 'check-ignore', '-z', '--stdin']
  const r = await run('git', args, {
    timeoutMs: GIT_TIMEOUT_MS,
    input: names.map((n) => prefijo + n).join('\0') + '\0',
    maxOutput: 4 * 1024 * 1024,
    ...(env ? { env } : {}),
  })
  // Código 1: nada ignorado. Otro código distinto de 0: no es un repositorio o git falló.
  if (r.error || r.timedOut || r.code !== 0) return new Set()
  const out = new Set<string>()
  for (const p of r.stdout.split('\0')) {
    if (p.startsWith(prefijo) && p.length > prefijo.length) out.add(p.slice(prefijo.length))
  }
  return out
}

export class FileService {
  constructor(private readonly deps: FileServiceDeps) {}

  async list(root: string, rel: string): Promise<DirListing> {
    if (!(await this.deps.roots.isAllowed(root))) return { status: 'not-allowed' }
    const target = await resolveInside(root, rel)
    if (!target) return { status: 'not-allowed' }
    let dirents
    try {
      dirents = await readdir(target.real, { withFileTypes: true })
    } catch {
      return { status: 'missing' }
    }
    const names = dirents.map((d) => d.name)
    const ignored = await this.deps.gitIgnored(root, rel, names).catch(() => new Set<string>())
    const entries: DirEntry[] = []
    for (const d of dirents) {
      entries.push({ name: d.name, kind: await this.kindOf(root, rel, d), ignored: ignored.has(d.name) })
    }
    return { status: 'ok', entries }
  }

  async read(root: string, rel: string): Promise<FileRead> {
    if (!(await this.deps.roots.isAllowed(root))) return { status: 'not-allowed' }
    const target = await resolveInside(root, rel)
    if (!target) return { status: 'not-allowed' }
    try {
      const st = await stat(target.real)
      if (!st.isFile()) return { status: 'missing' }
      if (st.size > MAX_EDIT_BYTES) return { status: 'too-big', size: st.size }
      const fh = await open(target.real, 'r')
      let data: Buffer
      try {
        data = await fh.readFile()
      } finally {
        await fh.close()
      }
      // El archivo pudo crecer entre el stat y la lectura.
      if (data.length > MAX_EDIT_BYTES) return { status: 'too-big', size: data.length }
      if (data.subarray(0, BINARY_SNIFF_BYTES).includes(0)) return { status: 'binary' }
      let text: string
      try {
        text = decoder().decode(data)
      } catch {
        return { status: 'binary' }
      }
      return { status: 'ok', text, hash: hashOf(data) }
    } catch (e) {
      // Que no exista no es lo mismo que no poder leerlo (sin permiso, un error de disco).
      return noExiste(e) ? { status: 'missing' } : { status: 'unreadable' }
    }
  }

  // Guarda de forma atómica y sin pisar cambios ajenos: solo escribe si el disco
  // sigue como lo leyó quien edita. `expectedHash === null` significa que el
  // archivo no debería existir.
  async write(root: string, rel: string, text: string, expectedHash: string | null): Promise<FileWrite> {
    if (!(await this.deps.roots.isAllowed(root))) return { status: 'not-allowed' }
    const target = await resolveInside(root, rel)
    if (!target) return { status: 'not-allowed' }
    const real = target.real
    const data = Buffer.from(text, 'utf8')
    let temporal: string | null = null
    try {
      let st: Stats | null = null
      try {
        st = await stat(real)
      } catch (e) {
        if (codeOf(e) !== 'ENOENT') return { status: 'error' }
      }
      if (st && !st.isFile()) return { status: 'error' }
      const diskHash = st ? await hashOfFile(real) : null
      if (diskHash !== expectedHash) return { status: 'conflict', diskHash }
      if (st) {
        // Renombrar encima solo pide permiso sobre la carpeta: sin esta
        // comprobación, un archivo de solo lectura se reemplazaría igual.
        if (!(await writable(real))) return { status: 'read-only' }
        // Con otro enlace duro, reemplazarlo lo separaría de los demás nombres.
        if (st.nlink > 1) return await this.writeInPlace(real, data, expectedHash)
      }

      // Un nombre corto y fijo: uno derivado del original pasaría de 255
      // caracteres con un nombre largo.
      temporal = join(dirname(real), `.termia-${randomBytes(6).toString('hex')}.tmp`)
      const mode = st ? st.mode & 0o7777 : 0o644
      const fh = await open(temporal, 'wx', mode)
      try {
        await writeRange(fh, data)
        if (st) await conservarDueño((this.deps.chown ?? ((h, uid, gid) => h.chown(uid, gid)))(fh, st.uid, st.gid))
        // open respeta el umask y chown puede quitar setuid: el modo exacto, al final.
        await fh.chmod(mode)
        // El contenido queda en el disco antes de que el nombre apunte a él.
        await fh.sync()
      } finally {
        await fh.close()
      }
      await (this.deps.rename ?? rename)(temporal, real)
      temporal = null
      return { status: 'saved', hash: hashOf(data) }
    } catch {
      return { status: 'error' }
    } finally {
      if (temporal) await unlink(temporal).catch(() => undefined)
    }
  }

  // Escribe sobre el mismo archivo, sin temporal: no es atómico, pero conserva
  // los enlaces duros (y el dueño, el grupo y el modo); los otros nombres del
  // archivo ven el cambio. El hash se vuelve a comprobar sobre el archivo ya
  // abierto, justo antes de escribir.
  private async writeInPlace(real: string, data: Buffer, expectedHash: string | null): Promise<FileWrite> {
    const fh = await (this.deps.openInPlace ?? ((p: string) => open(p, 'r+')))(real)
    try {
      const diskHash = await hashOfHandle(fh)
      if (diskHash !== expectedHash) return { status: 'conflict', diskHash }
      const oldSize = (await fh.stat()).size
      if (data.length > oldSize) {
        // Si crece, primero la parte que va después del final de hoy, y al
        // disco: si no hay espacio, falla aquí, antes de pisar un byte de lo que
        // había, y el archivo vuelve a su tamaño. Agrandarlo con ftruncate no
        // serviría: en APFS crece sin reservar bloques.
        try {
          await writeRange(fh, data, oldSize)
          await fh.sync()
        } catch (e) {
          await fh.truncate(oldSize).catch(() => undefined)
          throw e
        }
      }
      // Lo que ya ocupaba el archivo se pisa sin pedir espacio nuevo.
      await writeRange(fh, data, 0, Math.min(oldSize, data.length))
      // Si se achica, el corte va al final: el archivo nunca queda vacío a medio guardar.
      if (data.length < oldSize) await fh.truncate(data.length)
      await fh.sync()
    } finally {
      await fh.close()
    }
    return { status: 'saved', hash: hashOf(data) }
  }

  private async kindOf(root: string, rel: string, d: Dirent): Promise<DirEntry['kind']> {
    if (d.isDirectory()) return 'dir'
    if (!d.isSymbolicLink()) return 'file'
    const abs = join(root, rel, d.name)
    let real: string
    try {
      real = await realpath(abs)
    } catch {
      return 'link-broken'
    }
    const dentro = await resolveInside(root, join(rel, d.name))
    if (!dentro) return 'link-outside'
    try {
      return (await lstat(real)).isDirectory() ? 'dir' : 'file'
    } catch {
      return 'link-broken'
    }
  }
}
