import { createHash, randomBytes } from 'node:crypto'
import { chmod, lstat, open, readdir, realpath, rename, stat, unlink, writeFile } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import type { Dirent } from 'node:fs'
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
  // Solo para las pruebas: permite forzar un fallo del renombrado.
  rename?: typeof rename
}

export const hashOf = (data: Buffer): string => createHash('sha256').update(data).digest('hex')

const decoder = (): TextDecoder => new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })

// El archivo no está: no existe, o una parte de la ruta es un archivo y no una carpeta.
function noExiste(e: unknown): boolean {
  const code = (e as NodeJS.ErrnoException | null)?.code
  return code === 'ENOENT' || code === 'ENOTDIR'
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
    let temporal: string | null = null
    try {
      let diskHash: string | null = null
      let mode = 0o644
      try {
        const st = await stat(real)
        if (!st.isFile()) return { status: 'error' }
        mode = st.mode & 0o7777
        diskHash = hashOf(await this.readAll(real))
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== 'ENOENT') return { status: 'error' }
      }
      if (diskHash !== expectedHash) return { status: 'conflict', diskHash }

      const data = Buffer.from(text, 'utf8')
      temporal = join(dirname(real), `.${basename(real)}.termia-${randomBytes(6).toString('hex')}`)
      await writeFile(temporal, data, { mode, flag: 'wx' })
      // writeFile respeta el umask: se fija el modo exacto del original.
      await chmod(temporal, mode)
      await (this.deps.rename ?? rename)(temporal, real)
      temporal = null
      return { status: 'saved', hash: hashOf(data) }
    } catch {
      return { status: 'error' }
    } finally {
      if (temporal) await unlink(temporal).catch(() => undefined)
    }
  }

  private async readAll(path: string): Promise<Buffer> {
    const fh = await open(path, 'r')
    try {
      return await fh.readFile()
    } finally {
      await fh.close()
    }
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
