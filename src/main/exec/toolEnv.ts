import { constants } from 'node:fs'
import { access, stat } from 'node:fs/promises'
import { delimiter, isAbsolute, join } from 'node:path'
import { childBaseEnv } from '../pty/shellEnv'
import { runCommand } from './run'

const MARK = '__TERMIA_PATH__'

export interface ToolEnv {
  env(): Promise<Record<string, string>>
  which(name: string): Promise<string | null>
  resolve(spec: string[]): Promise<{ file: string; args: string[] } | { error: string }>
}

// Saca el PATH que imprimió la shell de login entre las dos marcas.
export function parseMarkedPath(stdout: string): string | null {
  const m = new RegExp(`${MARK}(.*?)${MARK}`, 's').exec(stdout)
  return m && m[1] ? m[1] : null
}

async function isExecutable(file: string): Promise<boolean> {
  try {
    await access(file, constants.X_OK)
    return (await stat(file)).isFile()
  } catch {
    return false
  }
}

// El entorno con el que se lanzan los programas externos: el del proceso, sin
// las variables internas, y con el PATH de la shell de login (una app abierta
// desde el Dock no hereda el de la terminal). Se consulta una sola vez.
export function createToolEnv(o: {
  shell: string
  baseEnv: NodeJS.ProcessEnv
  home: string
  run?: typeof runCommand
}): ToolEnv {
  const run = o.run ?? runCommand
  let cached: Promise<Record<string, string>> | null = null

  const load = async (): Promise<Record<string, string>> => {
    const base: Record<string, string> = {}
    for (const [k, v] of Object.entries(childBaseEnv(o.baseEnv))) if (v !== undefined) base[k] = v
    const fallback = [base.PATH, '/opt/homebrew/bin', '/usr/local/bin', join(o.home, '.local/bin')]
      .filter(Boolean)
      .join(delimiter)
    let path = fallback
    try {
      const r = await run(o.shell, ['-l', '-i', '-c', `printf "\\n${MARK}%s${MARK}\\n" "$PATH"`], {
        env: base,
        timeoutMs: 5000
      })
      const parsed = r.code === 0 && !r.error ? parseMarkedPath(r.stdout) : null
      if (parsed) path = parsed
    } catch {
      // se queda con el PATH de respaldo
    }
    return { ...base, PATH: path }
  }

  const env = (): Promise<Record<string, string>> => (cached ??= load())

  const which = async (name: string): Promise<string | null> => {
    if (name.includes('/')) return (await isExecutable(name)) ? name : null
    const path = (await env()).PATH ?? ''
    for (const dir of path.split(delimiter)) {
      if (!dir || !isAbsolute(dir)) continue
      const candidate = join(dir, name)
      if (await isExecutable(candidate)) return candidate
    }
    return null
  }

  const resolve = async (spec: string[]): Promise<{ file: string; args: string[] } | { error: string }> => {
    const [name, ...args] = spec
    if (!name) return { error: 'No hay ningún comando que ejecutar' }
    const file = await which(name)
    return file ? { file, args } : { error: `No encontré «${name}» en el PATH` }
  }

  return { env, which, resolve }
}
