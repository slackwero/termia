#!/bin/bash
# Instala (o actualiza) TermIA desde el último release de GitHub:
#
#   curl -fsSL https://raw.githubusercontent.com/slackwero/termia/main/scripts/instalar-desde-github.sh | bash
#
# Qué hace, en orden:
#   1. Comprueba que es una Mac con Apple Silicon y macOS 13 o más nuevo, y que
#      TermIA no está abierta.
#   2. Baja el .zip del último release y su lista de sumas SHA-256, y comprueba
#      que el .zip coincide.
#   3. Copia TermIA.app a /Applications (reemplaza la anterior) y la abre.
#
# Lo que baja curl no queda marcado como descargado de internet, así que macOS no
# pregunta al abrirla. TermIA no está firmada con un Developer ID de Apple: este
# script es la forma de instalarla sin pasar por «Abrir de todas formas».
set -euo pipefail

REPO="slackwero/termia"
# TERMIA_DESTINO cambia dónde queda (lo usan las pruebas).
DESTINO="${TERMIA_DESTINO:-/Applications/TermIA.app}"

falla() {
  echo "$1" >&2
  exit 1
}

[ "$(uname -s)" = "Darwin" ] || falla "TermIA es solo para macOS."
[ "$(uname -m)" = "arm64" ] || falla "TermIA necesita una Mac con Apple Silicon (M1 o más nueva)."
mayor=$(sw_vers -productVersion | cut -d. -f1)
[ "$mayor" -ge 13 ] || falla "TermIA necesita macOS 13 (Ventura) o más nuevo."
if pgrep -f 'TermIA\.app/Contents/MacOS/TermIA' >/dev/null; then
  falla "TermIA está abierta. Ciérrala con ⌘Q y vuelve a correr este comando desde otra terminal."
fi

echo "Buscando el último release de TermIA…"
release=$(curl -fsSL -H 'Accept: application/vnd.github+json' "https://api.github.com/repos/$REPO/releases/latest") ||
  falla "No se pudo consultar GitHub."
url_de() {
  printf '%s' "$release" | grep -o "\"browser_download_url\": *\"[^\"]*$1\"" | head -1 | sed 's/.*"\(https:[^"]*\)"/\1/'
}
zip_url=$(url_de '-arm64\.zip')
sumas_url=$(url_de 'SHA256SUMS\.txt')
[ -n "$zip_url" ] && [ -n "$sumas_url" ] || falla "El último release no trae el .zip para Apple Silicon o sus sumas SHA-256."
case "$zip_url" in https://github.com/"$REPO"/releases/download/*) ;; *) falla "La dirección de descarga no es la esperada." ;; esac

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
zip_nombre=$(basename "$zip_url")
# Las llaves importan: con un idioma UTF-8, la bash de macOS (3.2) toma la «…»
# pegada como parte del nombre de la variable.
echo "Bajando ${zip_nombre}…"
curl -fL --progress-bar -o "$tmp/$zip_nombre" "$zip_url"
curl -fsSL -o "$tmp/SHA256SUMS.txt" "$sumas_url"

esperada=$(awk -v f="$zip_nombre" '$2 == f || $2 == "*"f { print $1 }' "$tmp/SHA256SUMS.txt")
[ -n "$esperada" ] || falla "SHA256SUMS.txt no trae la suma de $zip_nombre."
obtenida=$(shasum -a 256 "$tmp/$zip_nombre" | awk '{ print $1 }')
[ "$esperada" = "$obtenida" ] || falla "La suma SHA-256 del archivo bajado no coincide: no se instaló nada."

ditto -x -k "$tmp/$zip_nombre" "$tmp/app"
[ -d "$tmp/app/TermIA.app" ] || falla "El archivo bajado no trae TermIA.app."

echo "Instalando en ${DESTINO}…"
if [ -w "$(dirname "$DESTINO")" ]; then
  rm -rf "$DESTINO"
  ditto "$tmp/app/TermIA.app" "$DESTINO"
else
  sudo rm -rf "$DESTINO"
  sudo ditto "$tmp/app/TermIA.app" "$DESTINO"
fi

echo "Listo: TermIA quedó en $DESTINO."
open "$DESTINO"
