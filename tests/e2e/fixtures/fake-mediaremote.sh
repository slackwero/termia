#!/bin/sh
# Un adaptador del "Ahora suena" falso para las pruebas de la música. Imita la
# línea de comandos de mediaremote-adapter (sin perl ni framework):
# - test: responde 0;
# - stream: imprime $HOME/ytmusic.json (lo que suena, una línea JSON) cada vez que cambia;
# - get --bundle-id=…: imprime $HOME/ytmusic-app.json (una lista JSON), o [];
# - get: imprime $HOME/ytmusic.json, o {};
# - send N y seek N: los anota en $HOME/ytmusic-comandos.txt.
now="$HOME/ytmusic.json"
case "$1" in
  test) exit 0 ;;
  stream)
    prev=''
    while :; do
      if [ -f "$now" ]; then c=$(cat "$now"); else c='{}'; fi
      if [ "$c" != "$prev" ]; then
        printf '{"type":"data","diff":false,"payload":%s}\n' "$c"
        prev="$c"
      fi
      sleep 0.1
    done ;;
  get)
    case "$2" in
      --bundle-id=*) if [ -f "$HOME/ytmusic-app.json" ]; then cat "$HOME/ytmusic-app.json"; else echo '[]'; fi ;;
      *) if [ -f "$now" ]; then cat "$now"; else echo '{}'; fi ;;
    esac ;;
  send|seek) echo "$1 $2" >> "$HOME/ytmusic-comandos.txt" ;;
esac
exit 0
