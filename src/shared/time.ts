const MIN = 60_000
const HOUR = 60 * MIN
const DAY = 24 * HOUR

// "hace un momento", "hace 3 min", "hace 2 h", "ayer", "hace 3 días".
export function relativeTime(then: number, now: number): string {
  const elapsed = Math.max(0, now - then)
  if (elapsed < MIN) return 'hace un momento'
  if (elapsed < HOUR) return `hace ${Math.floor(elapsed / MIN)} min`
  if (elapsed < DAY) return `hace ${Math.floor(elapsed / HOUR)} h`
  if (elapsed < 2 * DAY) return 'ayer'
  return `hace ${Math.floor(elapsed / DAY)} días`
}
