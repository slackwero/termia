export const FALLBACK_LANG = 'en_US.UTF-8'

// Una app abierta desde el Dock no recibe LANG, y sin él los acentos se rompen
// en la consola. Se deduce del idioma del sistema ("es-CL" → "es_CL.UTF-8").
export function deriveLang(locale: string | undefined): string {
  const match = /^([a-z]{2})[-_]([A-Z]{2})$/.exec(locale ?? '')
  if (!match) return FALLBACK_LANG
  return `${match[1]}_${match[2]}.UTF-8`
}
