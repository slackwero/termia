// `since` llega como lo imprime pmset: HH:MM:SS, con horas que pueden pasar de 24.
// Duración legible: "52 días", "3 h", "12 min", "un momento". null si el formato no es válido.
export function sinceSpan(since: string | null): string | null {
  const m = since ? /^(\d+):([0-5]\d):([0-5]\d)$/.exec(since.trim()) : null
  if (!m) return null
  const hours = Number(m[1])
  const minutes = Number(m[2])
  if (hours >= 24) {
    const days = Math.floor(hours / 24)
    return `${days} ${days === 1 ? 'día' : 'días'}`
  }
  if (hours >= 1) return `${hours} h`
  if (minutes >= 1) return `${minutes} min`
  return 'un momento'
}

// "hace 52 días", "hace 3 h", "hace 12 min", "hace un momento".
export function formatSince(since: string | null): string | null {
  const span = sinceSpan(since)
  return span === null ? null : `hace ${span}`
}
