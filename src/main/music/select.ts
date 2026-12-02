import type { MusicApp, SourceState } from '../../shared/music'

// Qué se muestra en la barra cuando Spotify y YouTube Music tienen canción: la
// que suena; si suenan las dos o ninguna, la última que sonó; sin saberlo, Spotify.
export function chooseShown(
  spotify: SourceState | null,
  youtube: SourceState | null,
  lastPlaying: MusicApp | null
): SourceState | null {
  if (!spotify || !youtube) return spotify ?? youtube
  const spotifyPlaying = spotify.track.playing
  const youtubePlaying = youtube.track.playing
  if (spotifyPlaying !== youtubePlaying) return spotifyPlaying ? spotify : youtube
  return lastPlaying === 'youtube-music' ? youtube : spotify
}
