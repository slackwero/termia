import type { ForgeKind } from '../../shared/forge'

const HOST = /^[a-z0-9]([a-z0-9.-]{0,251}[a-z0-9])?$/i
// Cada tramo de la ruta: sin guion inicial (no puede pasar por opción) ni «.» / «..».
const SEGMENT = /^[A-Za-z0-9_][A-Za-z0-9_.-]*$/

function cleanPath(raw: string): string | null {
  const path = raw.replace(/^\/+/, '').replace(/\/+$/, '').replace(/\.git$/i, '')
  const parts = path.split('/')
  if (parts.length < 2) return null
  if (!parts.every((p) => SEGMENT.test(p) && p !== '.' && p !== '..')) return null
  return parts.join('/')
}

// Saca host y ruta de la URL de un remoto de git. Solo ssh y https.
export function parseRemoteUrl(url: string): { host: string; path: string } | null {
  const text = url.trim()
  if (!text || /[\u0000-\u001f\u007f\s]/.test(text)) return null
  let host: string
  let rawPath: string
  if (text.includes('://')) {
    let u: URL
    try {
      u = new URL(text)
    } catch {
      return null
    }
    if (u.protocol !== 'ssh:' && u.protocol !== 'https:') return null
    host = u.hostname
    try {
      rawPath = decodeURIComponent(u.pathname)
    } catch {
      return null
    }
  } else {
    const m = /^(?:[^@/:]+@)?([^:/]+):(.+)$/.exec(text)
    if (!m) return null
    host = m[1]!
    rawPath = m[2]!
  }
  host = host.toLowerCase()
  if (!HOST.test(host)) return null
  const path = cleanPath(rawPath)
  return path ? { host, path } : null
}

export function forgeKindFor(host: string, gitlabHosts: string[]): ForgeKind | null {
  const h = host.toLowerCase()
  if (h === 'github.com') return 'github'
  // El token del Llavero solo viaja a gitlab.com o a un host que el usuario listó.
  if (h === 'gitlab.com' || gitlabHosts.some((x) => x.toLowerCase() === h)) return 'gitlab'
  return null
}
