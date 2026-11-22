const CONTROL_CHARS = /[\u0000-\u001f\u007f]/

// Cita una ruta absoluta para escribirla en la consola. Va entre comillas
// simples, donde la shell no expande nada; cada comilla simple se cierra, se
// escapa y se vuelve a abrir. Las rutas relativas o con caracteres de control se
// rechazan: un salto de línea ejecutaría lo que viene después.
export function quotePath(path: string): string | null {
  if (!path.startsWith('/') || CONTROL_CHARS.test(path)) return null
  return `'${path.replaceAll("'", "'\\''")}'`
}

// Arma un `cd` seguro para escribir en la consola.
export function quoteForCd(path: string): string | null {
  const quoted = quotePath(path)
  return quoted === null ? null : `cd -- ${quoted}`
}
