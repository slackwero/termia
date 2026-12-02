#!/bin/bash
# Compila TermIA, corre las pruebas empaquetadas y, solo si pasan todas, la
# instala en /Applications. Hay una sola copia instalada.
#
# Correrlo dos veces es seguro: la copia instalada se reemplaza recién cuando la
# nueva pasó las pruebas, y nunca con TermIA abierta (borrarle la app a una
# TermIA en uso la deja sin poder abrir consolas: "posix_spawnp failed.").
set -euo pipefail

cd "$(dirname "$0")/.."
DESTINO=/Applications/TermIA.app
STAGING=release-staging
NUEVA="$STAGING/mac-arm64/TermIA.app"

if pgrep -f 'TermIA\.app/Contents/MacOS/TermIA' >/dev/null; then
  echo "TermIA está abierta. Ciérrala con ⌘Q y corre esto desde otra terminal." >&2
  exit 1
fi
if [ -n "$(git status --porcelain --untracked-files=no)" ]; then
  echo "Hay cambios sin commit. La versión instalada tiene que salir de un commit." >&2
  exit 1
fi
if [ ! -w /Applications ]; then
  echo "No hay permiso para escribir en /Applications." >&2
  exit 1
fi

COMMIT=$(git rev-parse --short HEAD)
trap 'echo "Falló: no se instaló nada y $DESTINO quedó como estaba." >&2' ERR

echo "== Compilando $COMMIT"
rm -rf "$STAGING"
npm run build
./node_modules/.bin/electron-builder --mac dir --arm64 -c.directories.output="$STAGING"

echo "== Pruebas empaquetadas: no uses el teclado ni el mouse hasta que terminen"
TERMIA_RELEASE_DIR="$STAGING" npm run test:packaged

echo "== Instalando en $DESTINO"
rm -rf "$DESTINO.anterior"
if [ -e "$DESTINO" ]; then mv "$DESTINO" "$DESTINO.anterior"; fi
mv "$NUEVA" "$DESTINO"
rm -rf "$DESTINO.anterior" "$STAGING" release-test test-results
trap - ERR

open "$DESTINO"
echo "Instalada: $DESTINO"
echo "Versión: $COMMIT · $(git log -1 --format=%s)"
