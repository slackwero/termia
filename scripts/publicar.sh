#!/bin/bash
# Arma un release de TermIA y lo publica en GitHub:
#   1. compila y empaqueta para Apple Silicon (.dmg, .zip y la carpeta de la app);
#   2. corre las pruebas empaquetadas sobre esa misma app;
#   3. calcula las sumas SHA-256 (las comprueba el instalador de un comando);
#   4. crea la etiqueta vX.Y.Z, la sube y crea el release con gh.
#
# Se niega si hay cambios sin commit, si no está en main, si main no está igual
# en GitHub, si la etiqueta ya existe o si faltan las notas del release
# (docs/releases/<versión>.md). Si algo falla, no se publica nada.
set -euo pipefail

cd "$(dirname "$0")/.."
SALIDA=release

falla() {
  echo "$1" >&2
  exit 1
}

version=$(node -p "require('./package.json').version")
etiqueta="v$version"
notas="docs/releases/$version.md"

[ -z "$(git status --porcelain --untracked-files=no)" ] || falla "Hay cambios sin commit: el release tiene que salir de un commit."
[ "$(git branch --show-current)" = "main" ] || falla "El release sale de main."
[ -f "$notas" ] || falla "Faltan las notas del release: $notas"
git fetch -q origin main
[ "$(git rev-parse HEAD)" = "$(git rev-parse origin/main)" ] || falla "main no está igual en GitHub: súbelo primero (git push)."
if git rev-parse -q --verify "refs/tags/$etiqueta" >/dev/null; then falla "La etiqueta $etiqueta ya existe."; fi
command -v gh >/dev/null || falla "Falta gh (la CLI de GitHub)."

echo "== Compilando TermIA $version ($(git rev-parse --short HEAD))"
rm -rf "$SALIDA"
npm run build
./node_modules/.bin/electron-builder --mac --arm64 --publish never

dmg="$SALIDA/TermIA-$version-arm64.dmg"
zip="$SALIDA/TermIA-$version-arm64.zip"
[ -f "$dmg" ] && [ -f "$zip" ] || falla "electron-builder no dejó $dmg y $zip."

echo "== Pruebas empaquetadas: no uses el teclado ni el mouse hasta que terminen"
TERMIA_RELEASE_DIR="$SALIDA" npm run test:packaged

(cd "$SALIDA" && shasum -a 256 "$(basename "$dmg")" "$(basename "$zip")" >SHA256SUMS.txt)

echo "== Publicando $etiqueta"
git tag -a "$etiqueta" -m "TermIA $version"
git push origin "$etiqueta"
gh release create "$etiqueta" "$dmg" "$zip" "$SALIDA/SHA256SUMS.txt" --title "TermIA $version" --notes-file "$notas"
rm -rf release-test test-results
echo "Publicado: $(gh release view "$etiqueta" --json url --jq .url)"
