# mediaremote-adapter

Copia de [ungive/mediaremote-adapter](https://github.com/ungive/mediaremote-adapter), con licencia BSD de 3 cláusulas (`LICENSE`).

- **Commit:** `9e9dcbe4f05e322a35e818c256b3e960c3a74f28` (2026-11-27). Se copió el 2026-12-02 y se comprobó con `git rev-parse HEAD`.
- **Qué se copió:** `bin/`, `include/`, `src/` y `LICENSE`. Se dejaron fuera `.git`, `.vscode`, `scripts/`, el `README.md` y los archivos de configuración del autor.
- **Para qué sirve:** desde macOS 15.4, solo los procesos firmados por Apple pueden leer el "Ahora suena" del sistema (MediaRemote). `/usr/bin/perl` es uno de ellos: el script `bin/mediaremote-adapter.pl` carga con perl un framework pequeño que lo lee y lo controla. TermIA lo usa para mostrar y controlar YouTube Music en la barra superior.
- **Cómo se compila:** con `scripts/compilar-mediaremote.sh`, dentro de `npm run build`. La salida queda en `resources/mediaremote/`, que no se publica.

## Revisión del 2026-12-02

Se buscó en todo el código el uso de la red y la ejecución de programas (`NSURL`, `URLSession`, `socket`, `curl`, URLs, `system()`, `exec*`, `popen`, `NSTask` y `posix_spawn`):

- **No usa la red.** La única URL que se carga es la ruta local del framework MediaRemote del sistema (`src/private/MediaRemote.m`). Las otras dos son un comentario y un ejemplo comentado (`src/utility/helpers.m`).
- **El único proceso que lanza** es su propio cliente de prueba, y solo con el comando `test` (`src/adapter/test.m`). Su ruta llega como argumento.
- **Lo que escribe** es la salida estándar (JSON). No escribe archivos.

Al actualizar a otro commit, hay que repetir esta revisión y anotar el commit nuevo aquí.
