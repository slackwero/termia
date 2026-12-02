#!/bin/sh
# Un «claude» interactivo falso para las pruebas de reabrir las consolas. Anota
# sus argumentos en $HOME/claude-args.txt. Sin argumentos, crea una sesión como
# lo hace Claude Code: su archivo en ~/.claude/sessions/<pid>.json y su
# transcripción en ~/.claude/projects/<carpeta codificada>/<id>.jsonl. Después
# se queda esperando con el mismo pid, como un Claude abierto.
echo "$*" >> "$HOME/claude-args.txt"
if [ "$#" -eq 0 ]; then
  id=11111111-2222-4333-8444-555555555555
  # Como Claude Code: todo lo que no es letra o número pasa a «-», carácter por carácter.
  dir=$(/usr/bin/perl -CSDA -e '$_ = shift; s/[^A-Za-z0-9]/-/g; print' "$PWD")
  mkdir -p "$HOME/.claude/projects/$dir" "$HOME/.claude/sessions"
  echo '{"type":"user"}' > "$HOME/.claude/projects/$dir/$id.jsonl"
  cwd=$(/usr/bin/perl -CSDA -e 'my $s = shift; $s =~ s/(["\\])/\\$1/g; print $s' "$PWD")
  printf '{"pid":%s,"sessionId":"%s","cwd":"%s","kind":"interactive"}' "$$" "$id" "$cwd" > "$HOME/.claude/sessions/$$.json"
fi
exec sleep 600
