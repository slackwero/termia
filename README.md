# TermIA

Una app de terminal para macOS, a medio camino entre Warp y VS Code, con integración a [Claude Code](https://claude.com/claude-code).

El nombre junta tres palabras: **Term**inal, **IA** (inteligencia artificial) y **mía**, porque está hecha a la medida de quien la usa.

> **Estado: prototipo 1.** Funciona la base: consolas reales en pestañas que se identifican solas, la vista de rutas y los límites de Claude. El resto de las funciones está en "Lo que viene".

## Qué incluye el prototipo 1

- **Consolas reales en pestañas**, con tu shell y tu configuración de siempre.
- **Pestañas que se identifican solas:**
  - Cada pestaña muestra `proyecto · lo que corre`, por ejemplo `termia · npm run dev`.
  - Cada proyecto tiene su color, el mismo en todas sus pestañas.
  - Con doble clic le pones un nombre fijo.
- **Barra de actividad y vista Rutas:**
  - **Favoritas** (con su color) y **recientes**.
  - Un clic hace `cd` en la consola activa, o abre una consola nueva si esa consola está ocupada.
  - ⌘ clic abre siempre una consola nueva.
- **Marcas de comando:** una marca verde o naranja junto a cada comando, según cómo terminó. Al pasar el mouse muestra el código de salida y la duración.
- **Límites de uso de Claude** en la barra superior, con la antigüedad del dato (ver más abajo cómo activarlos).
- **Confirmación** al cerrar una pestaña o salir de la app con comandos en curso.
- **App instalable:** un `.app` que se abre desde el Dock o Spotlight, con el mismo PATH e idioma que una terminal normal.

## Lo que viene

- Vista de consolas abiertas, merge requests con el estado de sus pipelines y sesiones de Claude Code para retomarlas.
- Aviso en la pestaña cuando Claude Code termina o pide permiso, y un botón para explicar el último error con Claude Code, sin API key.
- Rama y estado de git por consola.
- Panel de puertos: qué está escuchando, en qué interfaz y abrirlo en el router.
- Estado de `caffeinate`, con un botón que maneja solo el suyo y deja ver los que lanzan otros programas.
- Ícono en la barra de menú de macOS.
- Secretos desde el Llavero de macOS.

## Construir e instalar

Requisitos: una Mac con Apple Silicon, Node.js 22 o más nuevo y las Command Line Tools de Xcode (`xcode-select --install`), que hacen falta para compilar `node-pty`.

```sh
npm install
npm run dist
cp -R release/mac-arm64/TermIA.app /Applications/
```

La app lleva una firma ad-hoc: abre sin problemas en la Mac donde se compiló. Para repartirla a otras personas hace falta firmarla con un Developer ID de Apple y notarizarla.

Como una terminal suele tener permisos de privacidad de macOS (Acceso total al disco, por ejemplo), la app instalable apaga los fuses de Electron que permitirían a otro proceso usarla para correr su propio código: `RunAsNode`, `NODE_OPTIONS` y `--inspect`.

## Límites de uso de Claude

Claude Code le pasa los límites de uso de tu plan a la statusline, y solo mientras hay una sesión abierta. Para que TermIA los vea, agrega esta línea a tu script de statusline (`$input` es la variable donde tu script guarda lo que recibe por la entrada estándar; el nombre depende de tu script):

```sh
termia_dir="$HOME/Library/Application Support/TermIA"
{ mkdir -p "$termia_dir" \
  && printf '%s' "$input" > "$termia_dir/claude-statusline.json.$$" \
  && mv "$termia_dir/claude-statusline.json.$$" "$termia_dir/claude-statusline.json"; } 2>/dev/null || true
```

Cada proceso usa su propio archivo temporal, así que dos sesiones de Claude Code no se pisan, y si algo falla tu statusline sigue igual.

TermIA solo lee los porcentajes de uso de ese archivo. Nunca edita tu statusline.

## Integración de shell

Para saber en qué carpeta está cada consola y qué comando corre, TermIA arranca zsh con su propia carpeta de configuración (`resources/shell/zsh`). Esa carpeta carga tus archivos (`.zshenv`, `.zprofile`, `.zshrc`, `.zlogin`) sin modificarlos y agrega marcas estándar (OSC 133, OSC 7) al prompt. Tu historial sigue en `~/.zsh_history`.

Con otra shell, TermIA funciona igual, pero las pestañas usan el nombre del proceso en vez del proyecto.

## Desarrollo

```sh
npm run dev               # la app con recarga en caliente
npm run typecheck
npm test                  # pruebas unitarias
npm run test:integration  # zsh y node-pty reales, dentro de Electron
npm run test:e2e          # la app compilada, con Playwright
npm run test:packaged     # la app empaquetada (después de npm run dist)
```

## Stack

Electron + TypeScript + React + [xterm.js](https://xtermjs.org/) + [node-pty](https://github.com/microsoft/node-pty), el mismo motor de terminal que usa VS Code. Se compila con electron-vite y se empaqueta con electron-builder.

## Licencia

[MIT](LICENSE)
