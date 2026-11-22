import { readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { InvalidInputError } from '../validate'

export type CommandSpec = string[]

export interface ServiceConfig {
  name: string
  status: CommandSpec | null
  start: CommandSpec | null
  stop: CommandSpec | null
  detail: CommandSpec | null
}

export interface PortForwardConfig {
  list: CommandSpec
  open: CommandSpec
  close: CommandSpec
}

export interface LocalConfig {
  services: ServiceConfig[]
  portForward: PortForwardConfig | null
  gitlab: { secret: string; hosts: string[] }
}

export const EMPTY_CONFIG: LocalConfig = {
  services: [],
  portForward: null,
  gitlab: { secret: 'gitlab', hosts: [] }
}

export interface ConfigResult {
  config: LocalConfig
  error: string | null
}

const MAX_BYTES = 1_000_000
const MAX_SERVICES = 10
const MAX_NAME = 60
const MAX_ARGS = 32
const MAX_ARG_LENGTH = 1000
const PORT_PLACEHOLDER = '{puerto}'
// La misma regla que los nombres de `termia-secreto`.
const SECRET_NAME = /^[a-z0-9][a-z0-9._-]{0,63}$/
const HOST_NAME = /^(?=.{1,253}$)[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)*$/i
// eslint-disable-next-line no-control-regex
const CONTROL = /[\x00-\x1f\x7f-\x9f]/

function emptyConfig(): LocalConfig {
  return { services: [], portForward: null, gitlab: { secret: EMPTY_CONFIG.gitlab.secret, hosts: [] } }
}

function isRecord(x: unknown): x is Record<string, unknown> {
  return typeof x === 'object' && x !== null && !Array.isArray(x)
}

// Valida un comando: lista de 1 a 32 strings, sin caracteres de control. Lanza
// con el motivo si no sirve. `{puerto}` solo se admite entero, como argumento.
function asCommand(x: unknown, allowPort: boolean): CommandSpec {
  if (!Array.isArray(x)) throw new Error('el comando debe ser una lista de textos')
  if (x.length === 0) throw new Error('el comando está vacío')
  if (x.length > MAX_ARGS) throw new Error(`el comando tiene más de ${MAX_ARGS} argumentos`)
  for (const [i, arg] of x.entries()) {
    if (typeof arg !== 'string') throw new Error('el comando debe ser una lista de textos')
    // Un argumento vacío es válido (p. ej. `-T ''`); solo el ejecutable no puede serlo.
    if (i === 0 && arg.length === 0) throw new Error('el ejecutable del comando está vacío')
    if (arg.length > MAX_ARG_LENGTH) throw new Error(`un argumento pasa de ${MAX_ARG_LENGTH} caracteres`)
    if (CONTROL.test(arg)) throw new Error('el comando tiene caracteres de control')
    if (arg.includes(PORT_PLACEHOLDER) && (!allowPort || arg !== PORT_PLACEHOLDER)) {
      throw new Error(`${PORT_PLACEHOLDER} solo se admite como argumento completo del reenvío`)
    }
  }
  return x as string[]
}

function optionalCommand(x: unknown): CommandSpec | null {
  return x === undefined || x === null ? null : asCommand(x, false)
}

function parseService(x: unknown): ServiceConfig {
  if (!isRecord(x)) throw new Error('no es un objeto')
  const name = x.nombre
  if (typeof name !== 'string' || name.trim() === '' || Array.from(name).length > MAX_NAME) {
    throw new Error(`el nombre debe tener de 1 a ${MAX_NAME} caracteres`)
  }
  if (CONTROL.test(name)) throw new Error('el nombre tiene caracteres de control')
  return {
    name: name.trim(),
    status: optionalCommand(x.estado),
    start: optionalCommand(x.encender),
    stop: optionalCommand(x.apagar),
    detail: optionalCommand(x.detalle)
  }
}

function parsePortForward(x: unknown): PortForwardConfig {
  if (!isRecord(x)) throw new Error('no es un objeto')
  const list = asCommand(x.listar, false)
  const open = asCommand(x.abrir, true)
  const close = asCommand(x.cerrar, true)
  if (!open.includes(PORT_PLACEHOLDER)) throw new Error(`«abrir» debe llevar ${PORT_PLACEHOLDER}`)
  if (!close.includes(PORT_PLACEHOLDER)) throw new Error(`«cerrar» debe llevar ${PORT_PLACEHOLDER}`)
  return { list, open, close }
}

function parseGitlab(x: unknown, errors: string[]): LocalConfig['gitlab'] {
  const out = { secret: EMPTY_CONFIG.gitlab.secret, hosts: [] as string[] }
  if (x === undefined) return out
  if (!isRecord(x)) {
    errors.push('gitlab: no es un objeto')
    return out
  }
  if (x.secreto !== undefined) {
    if (typeof x.secreto === 'string' && SECRET_NAME.test(x.secreto)) out.secret = x.secreto
    else errors.push('gitlab: el secreto debe cumplir [a-z0-9][a-z0-9._-]{0,63}')
  }
  if (x.hosts !== undefined) {
    if (Array.isArray(x.hosts) && x.hosts.every((h) => typeof h === 'string' && HOST_NAME.test(h))) {
      out.hosts = (x.hosts as string[]).map((h) => h.toLowerCase())
    } else {
      errors.push('gitlab: hosts debe ser una lista de nombres de host')
    }
  }
  return out
}

// Valida el contenido de config.json y lo pasa a los nombres internos. Lo que no
// sirve se descarta por partes y se explica en `error`; el resto se conserva.
export function parseLocalConfig(raw: unknown): ConfigResult {
  const config = emptyConfig()
  if (!isRecord(raw)) return { config, error: 'config.json debe ser un objeto' }
  const errors: string[] = []

  if (raw.servicios !== undefined) {
    if (!Array.isArray(raw.servicios)) {
      errors.push('servicios debe ser una lista')
    } else {
      if (raw.servicios.length > MAX_SERVICES) {
        errors.push(`solo se admiten ${MAX_SERVICES} servicios: se ignoran los demás`)
      }
      raw.servicios.slice(0, MAX_SERVICES).forEach((item, i) => {
        try {
          config.services.push(parseService(item))
        } catch (e) {
          errors.push(`servicio ${i + 1}: ${(e as Error).message}`)
        }
      })
    }
  }

  const reenvio = isRecord(raw.puertos) ? raw.puertos.reenvio : undefined
  if (reenvio !== undefined) {
    try {
      config.portForward = parsePortForward(reenvio)
    } catch (e) {
      errors.push(`reenvío de puertos: ${(e as Error).message}`)
    }
  }

  config.gitlab = parseGitlab(raw.gitlab, errors)
  return { config, error: errors.length > 0 ? errors.join('; ') : null }
}

// De los errores de config.json, la parte que toca a una sección. Los errores
// generales (archivo ilegible, JSON roto) valen para todas.
export function configErrorFor(error: string | null, section: 'puertos' | 'gitlab'): string | null {
  if (error === null) return null
  const prefix = section === 'puertos' ? 'reenvío de puertos:' : 'gitlab:'
  const own = error.split('; ').filter((part) => part.startsWith(prefix) || /^(config\.json|No se pudo leer)/.test(part))
  return own.length > 0 ? own.join('; ') : null
}

// Lee <dir>/config.json. Si no existe, la configuración queda vacía y sin error.
// No aparta ni modifica el archivo: es del usuario.
export async function loadLocalConfig(dir: string): Promise<ConfigResult> {
  const file = join(dir, 'config.json')
  let text: string
  try {
    const info = await stat(file)
    if (info.size > MAX_BYTES) return { config: emptyConfig(), error: 'config.json es demasiado grande' }
    text = await readFile(file, 'utf8')
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return { config: emptyConfig(), error: null }
    return { config: emptyConfig(), error: 'No se pudo leer config.json' }
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return { config: emptyConfig(), error: 'config.json no es un JSON válido' }
  }
  return parseLocalConfig(parsed)
}

// Sustituye el argumento `{puerto}` por el número, ya validado (1 a 65535).
export function fillPort(cmd: CommandSpec, port: number): CommandSpec {
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new InvalidInputError('puerto inválido')
  return cmd.map((arg) => (arg === PORT_PLACEHOLDER ? String(port) : arg))
}
