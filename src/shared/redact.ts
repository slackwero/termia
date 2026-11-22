const OCULTO = '[oculto]'

// Patrones de credenciales conocidas. Cada uno oculta solo el valor y deja
// legible el contexto (la clave o el encabezado).
const PEM = /-----BEGIN ([A-Z ]*PRIVATE KEY[A-Z ]*)-----[\s\S]*?(?:-----END \1-----|$)/g
// Todo el valor del encabezado: entrecomillado (JSON) o hasta el fin de línea.
const AUTH_HEADER = /(["']?Authorization["']?\s*:\s*)(?:"[^"]*"|'[^']*'|[^\r\n]*)/gi
const BEARER = /\b(Bearer\s+)[A-Za-z0-9._~+/=-]+/gi
// Credenciales dentro de una URL: esquema://usuario:clave@host.
const URL_CREDENTIALS = /(\b[a-z][a-z0-9+.-]{0,15}:\/\/[^\s:/@]{1,200}:)[^\s@/]{1,200}(?=@)/gi
const JWT = /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g
const TOKENS: RegExp[] = [
  /\bgl(?:pat|ptt|dt|rt|soat|cbt)-[A-Za-z0-9_-]{10,}/g,
  /\bgithub_pat_[A-Za-z0-9_]{10,}/g,
  /\bgh[pousr]_[A-Za-z0-9]{20,}/g,
  /\bsk-ant-[A-Za-z0-9_-]{4,}/g,
  /\bsk-[A-Za-z0-9_-]{20,}/g,
  /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g,
  /\bxox[abprs]-[A-Za-z0-9-]{4,}/g,
  /\bxapp-[A-Za-z0-9-]{4,}/g
]
const KEY_WORDS = 'token|password|passwd|secret|api[_-]?key|access[_-]?key|private[_-]?key|credential'
// token=abc, "password": "x", password: hunter2, SECRET="x y". Exige el
// separador: la palabra sola ("fix token parsing") no se toca.
const KEY_VALUE = new RegExp(
  `\\b([\\w.-]{0,64}(?:${KEY_WORDS})[\\w.-]{0,64})(["']?\\s*[=:]\\s*)("[^"\\n]*"|'[^'\\n]*'|\\[[^\\]]{0,2000}\\]|[^\\s"']+)`,
  'gi'
)
// Con «:» y una clave de contraseña o secreto, un valor sin comillas llega hasta
// el fin de línea (puede tener espacios): «password: mi frase larga».
const LINE_VALUE = /\b([\w.-]{0,64}(?:password|passwd|secret)[\w.-]{0,64})(["']?\s*:\s*)(?!["'[\s])[^\r\n]+/gi
// Opciones de línea de comandos con el valor separado por espacio.
const FLAG_VALUE = new RegExp(
  `(\\B--[\\w-]{0,64}(?:${KEY_WORDS})[\\w-]{0,64}\\s+)(?!-)("[^"\\n]*"|'[^'\\n]*'|\\S+)`,
  'gi'
)

// Reemplaza por «[oculto]» los secretos que reconoce antes de mandar un texto
// afuera. No es exhaustiva: cubre los formatos más comunes.
// Solo las claves privadas PEM (con o sin cierre): es lineal, así que sirve para
// pasarlo por una salida completa antes de recortarla.
export function redactPemBlocks(text: string): string {
  return text.replace(PEM, OCULTO)
}

export function redactSecrets(text: string): string {
  let out = redactPemBlocks(text)
  out = out.replace(AUTH_HEADER, (_m, head: string) => {
    const value = _m.slice(head.length)
    const quote = value.startsWith('"') || value.startsWith("'") ? value[0] : ''
    return `${head}${quote}${OCULTO}${quote}`
  })
  out = out.replace(BEARER, `$1${OCULTO}`)
  out = out.replace(URL_CREDENTIALS, `$1${OCULTO}`)
  out = out.replace(JWT, OCULTO)
  for (const re of TOKENS) out = out.replace(re, OCULTO)
  out = out.replace(LINE_VALUE, (_m, key: string, sep: string) => `${key}${sep}${OCULTO}`)
  out = out.replace(KEY_VALUE, (_m, key: string, sep: string, value: string) => {
    // Un JSON ("clave": "valor") conserva sus comillas; SECRET="x y" no.
    const keepQuotes = /^["']/.test(sep) && /^["']/.test(value)
    return `${key}${sep}${keepQuotes ? value[0] + OCULTO + value[0] : OCULTO}`
  })
  return out.replace(FLAG_VALUE, `$1${OCULTO}`)
}
