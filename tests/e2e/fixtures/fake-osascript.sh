#!/bin/sh
# Un «osascript» falso para las pruebas de la música. Recibe `-e <guion>`:
# - anota cada guion en $HOME/spotify-comandos.txt;
# - si existe $HOME/spotify-denegado, responde como macOS sin permiso (-1743);
# - el guion de lectura responde con $HOME/spotify.txt, o «cerrado» si no existe;
# - los comandos (playpause, next track…) no responden nada.
script="$2"
printf '%s\n---\n' "$script" >> "$HOME/spotify-comandos.txt"
if [ -f "$HOME/spotify-denegado" ]; then
  echo 'execution error: No autorizado para enviar Apple events a Spotify. (-1743)' >&2
  exit 1
fi
case "$script" in
  *'return "cerrado"'*)
    if [ -f "$HOME/spotify.txt" ]; then cat "$HOME/spotify.txt"; else echo cerrado; fi ;;
esac
exit 0
