const OCULTO = '[oculto]'

// Patrones de credenciales conocidas. Cada uno oculta solo el valor y deja
// legible el contexto (la clave o el encabezado).
const PEM = /-----BEGIN ([A-Z ]*PRIVATE KEY)-----[\s\S]*?(?:-----END \1-----|$)/g
const AUTH_HEADER = /\b(Authorization\s*:\s*(?:(?:Bearer|Basic|Token)\s+)?)[^\s"']+/gi
const BEARER = /\b(Bearer\s+)[A-Za-z0-9._~+/=-]+/gi
const TOKENS: RegExp[] = [
  /\bglpat-[A-Za-z0-9_-]{10,}/g,
  /\bgithub_pat_[A-Za-z0-9_]{10,}/g,
  /\bgh[pousr]_[A-Za-z0-9]{20,}/g,
  /\bsk-ant-[A-Za-z0-9_-]{4,}/g,
  /\bsk-[A-Za-z0-9_-]{20,}/g,
  /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g,
  /\bxox[abprs]-[A-Za-z0-9-]{4,}/g
]
// token=abc, password: hunter2, SECRET="x y". Exige el separador: la palabra
// sola ("fix token parsing") no se toca.
const KEY_VALUE = /\b([\w.-]*(?:token|password|passwd|secret)[\w.-]*)(\s*[=:]\s*)("[^"]*"|'[^']*'|[^\s"']+)/gi

// Reemplaza por «[oculto]» los secretos que reconoce antes de mandar un texto
// afuera. No es exhaustiva: cubre los formatos más comunes.
export function redactSecrets(text: string): string {
  let out = text.replace(PEM, OCULTO)
  out = out.replace(AUTH_HEADER, `$1${OCULTO}`)
  out = out.replace(BEARER, `$1${OCULTO}`)
  for (const re of TOKENS) out = out.replace(re, OCULTO)
  return out.replace(KEY_VALUE, (_m, key: string, sep: string) => `${key}${sep}${OCULTO}`)
}
