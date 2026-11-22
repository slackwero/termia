import type { PipelineState } from '../../shared/forge'
import { cleanText } from '../../shared/sanitize'

// Solo enlaces https del mismo host: lo demás no llega a la interfaz.
export function safeUrl(x: unknown, host: string): string | null {
  if (typeof x !== 'string' || x.length > 2048) return null
  try {
    const u = new URL(x)
    return u.protocol === 'https:' && !u.username && !u.password && u.hostname.toLowerCase() === host.toLowerCase() ? u.href : null
  } catch {
    return null
  }
}

export const text = (x: unknown, max: number): string | null => cleanText(x, max) || null

export const isRecord = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x)

export const asList = (x: unknown): Record<string, unknown>[] => (Array.isArray(x) ? x.filter(isRecord) : [])

export const ISO_OR_NULL = (x: unknown): string | null => {
  const s = text(x, 40)
  return s && !Number.isNaN(Date.parse(s)) ? s : null
}

export type { PipelineState }
