import type { runCommand } from '../exec/run'

const SECURITY_TIMEOUT_MS = 5000
// Lo que puede traer un token de GitLab. Nada de espacios, comillas ni saltos de
// línea: así el valor viaja seguro dentro de la línea de `security -i`.
const TOKEN_FORMAT = /^[A-Za-z0-9_.-]{20,255}$/

// Servicio y cuenta viajan sin comillas en la línea de `security -i`; la etiqueta
// va entre comillas, así que admite espacios pero nunca comillas, barras ni controles.
const NAME_FORMAT = /^[A-Za-z0-9:._-]{1,128}$/
const LABEL_FORMAT = /^[A-Za-z0-9 :._-]{1,128}$/

export interface KeychainItem {
  service: string
  account: string
  label: string
}

// El token personal: el mismo ítem que `termia-secreto guardar <secreto> GITLAB_TOKEN`.
export function patItem(secret: string): KeychainItem {
  return { service: `termia:${secret}`, account: 'GITLAB_TOKEN', label: `TermIA: ${secret}` }
}

// El refresh token de la conexión OAuth.
export const OAUTH_ITEM: KeychainItem = { service: 'termia:gitlab-oauth', account: 'GITLAB_REFRESH', label: 'TermIA: GitLab OAuth' }

export function isTokenFormat(x: string): boolean {
  return TOKEN_FORMAT.test(x)
}

const withKeychain = (args: string[], keychain?: string): string[] => (keychain ? [...args, keychain] : args)

// Lee un secreto. Solo lo llama el proceso principal; el valor no se guarda en
// disco ni se registra. `keychain` solo lo usan las pruebas.
export async function readSecret(
  run: typeof runCommand,
  securityBin: string,
  item: KeychainItem,
  env?: Record<string, string>,
  keychain?: string
): Promise<string | null> {
  const args = withKeychain(['find-generic-password', '-s', item.service, '-a', item.account, '-w'], keychain)
  const r = await run(securityBin, args, { timeoutMs: SECURITY_TIMEOUT_MS, env })
  if (r.code !== 0) return null
  const value = r.stdout.trim()
  return value || null
}

// El valor va por la entrada estándar de `security -i`, nunca como argumento: un
// argumento se ve en la lista de procesos. `security -i` no siempre falla con un
// código distinto de 0, así que se confirma leyendo el ítem de vuelta.
export async function saveSecret(
  run: typeof runCommand,
  securityBin: string,
  item: KeychainItem,
  value: string,
  keychain?: string
): Promise<void> {
  if (!isTokenFormat(value)) throw new Error('No se pudo guardar el token en el Llavero')
  if (!NAME_FORMAT.test(item.service) || !NAME_FORMAT.test(item.account) || !LABEL_FORMAT.test(item.label)) {
    throw new Error('El ítem del Llavero tiene caracteres no permitidos')
  }
  const line =
    `add-generic-password -a ${item.account} -s ${item.service} -l "${item.label}" -U -w ${value}` +
    `${keychain ? ` ${keychain}` : ''}\n`
  await run(securityBin, ['-i'], { timeoutMs: SECURITY_TIMEOUT_MS, input: line })
  const back = await readSecret(run, securityBin, item, undefined, keychain)
  if (back !== value) throw new Error('No se pudo guardar el token en el Llavero')
}

// Borra un secreto. Que no exista no es un error.
export async function deleteSecret(run: typeof runCommand, securityBin: string, item: KeychainItem, keychain?: string): Promise<void> {
  await run(securityBin, withKeychain(['delete-generic-password', '-s', item.service, '-a', item.account], keychain), {
    timeoutMs: SECURITY_TIMEOUT_MS
  })
}
