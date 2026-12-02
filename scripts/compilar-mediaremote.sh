#!/bin/bash
# Compila el adaptador del "Ahora suena" de macOS (vendor/mediaremote-adapter)
# en resources/mediaremote/. Lo usa TermIA para mostrar y controlar YouTube
# Music. Corre dentro de npm run build; si nada cambió, no hace nada.
set -euo pipefail

cd "$(dirname "$0")/.."
SRC=vendor/mediaremote-adapter
OUT=resources/mediaremote
FRAMEWORK="$OUT/MediaRemoteAdapter.framework"
LIB="$FRAMEWORK/MediaRemoteAdapter"
CLIENT="$OUT/MediaRemoteAdapterTestClient"
SCRIPT="$OUT/mediaremote-adapter.pl"

if [ -f "$LIB" ] && [ -f "$CLIENT" ] && [ -f "$SCRIPT" ] && [ -z "$(find "$SRC" "$0" -newer "$LIB" -type f -print -quit)" ]; then
  exit 0
fi

echo "== Compilando el adaptador del Ahora suena"
rm -rf "$OUT"
mkdir -p "$FRAMEWORK"

# Las opciones de su CMakeLists: ARC y símbolos visibles, para que perl pueda
# llamar a las funciones del framework.
clang -dynamiclib -arch arm64 -fobjc-arc -fvisibility=default \
  -I "$SRC/include" -I "$SRC/src" \
  "$SRC"/src/adapter/*.m "$SRC"/src/private/*.m "$SRC"/src/utility/*.m \
  -framework Foundation -framework AppKit -framework UniformTypeIdentifiers \
  -install_name @rpath/MediaRemoteAdapter \
  -o "$LIB"

clang -arch arm64 -fobjc-arc \
  -I "$SRC/src/test" \
  "$SRC/src/test/main.m" "$SRC/src/test/NowPlayingTest.m" \
  -framework Foundation -framework MediaPlayer \
  -o "$CLIENT"

codesign --force --sign - "$LIB"
codesign --force --sign - "$CLIENT"
cp "$SRC/bin/mediaremote-adapter.pl" "$SCRIPT"
