#!/bin/sh
# Un `security` falso para las pruebas: guarda cada ítem en un archivo dentro del
# HOME de la prueba. Entiende find-generic-password -w, delete-generic-password
# y una línea add-generic-password por la entrada estándar de `-i`.
dir="$HOME/.llavero-falso"
mkdir -p "$dir"
archivo() { printf '%s/%s__%s' "$dir" "$(printf '%s' "$1" | tr ':/' '__')" "$2"; }
leer_flags() {
  s=''; a=''; w=''
  while [ $# -gt 0 ]; do
    case "$1" in
      -s) s="$2"; shift ;;
      -a) a="$2"; shift ;;
      -w) w="$2"; shift ;;
    esac
    shift
  done
}
case "$1" in
  find-generic-password)
    shift; leer_flags "$@"
    f="$(archivo "$s" "$a")"
    [ -f "$f" ] || exit 44
    cat "$f"; echo ;;
  delete-generic-password)
    shift; leer_flags "$@"
    rm -f "$(archivo "$s" "$a")" ;;
  -i)
    read -r linea
    # shellcheck disable=SC2086
    set -- $linea
    shift; leer_flags "$@"
    printf '%s' "$w" > "$(archivo "$s" "$a")" ;;
  *)
    echo "uso desconocido" >&2; exit 2 ;;
esac
