import type { Settings } from '../../shared/settings'

// Lo que el proceso principal hace con los ajustes. Los avisos (notificación y
// sonido) se leen al momento de mostrar cada uno, así que no están aquí.
export interface MainEffects {
  setTray(on: boolean): void
  setDockBadge(on: boolean): void
  setMusic(m: { spotify: boolean; youtube: boolean }): void
  // Las sugerencias en línea de las consolas (el archivo de marca que lee zsh).
  setSuggestions(on: boolean): void
}

function music(s: Settings): { spotify: boolean; youtube: boolean } {
  return { spotify: s.music && s.musicSpotify, youtube: s.music && s.musicYoutube }
}

// Aplica los ajustes del proceso principal: al arrancar (prev null), todos; después,
// solo lo que cambió.
export function applyMainSettings(s: Settings, prev: Settings | null, fx: MainEffects): void {
  if (!prev || prev.trayIcon !== s.trayIcon) fx.setTray(s.trayIcon)
  if (!prev || prev.dockBadge !== s.dockBadge) fx.setDockBadge(s.dockBadge)
  const now = music(s)
  const before = prev ? music(prev) : null
  if (!before || before.spotify !== now.spotify || before.youtube !== now.youtube) fx.setMusic(now)
  if (!prev || prev.inlineSuggestions !== s.inlineSuggestions) fx.setSuggestions(s.inlineSuggestions)
}
