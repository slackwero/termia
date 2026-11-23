# TermIA — Prototipo 1: diseño

- **Fecha:** 2026-11-20
- **Estado:** aprobado. El usuario aprobó por adelantado este diseño y el plan que sale de él.
- **Mocks:** tres pantallas (Prototipo 1, Visión completa y Barra de menú) en un lienzo privado del usuario. Este documento manda donde difieran.

## Intención

TermIA es una app de terminal para macOS hecha a la medida de quien la usa: a medio camino entre Warp y VS Code, con varias consolas, una barra de actividad que cambia lo que muestra la barra lateral, e integración con Claude Code a través de su CLI y la suscripción normal, sin API key.

El prototipo 1 construye la base sobre la que se agregará todo lo demás: consolas reales en pestañas, una barra lateral con una vista que funciona y los límites de uso de Claude a la vista.

Un dolor concreto lo guía: **el usuario abre muchas terminales y después no sabe qué pestaña es cuál.** Las pestañas tienen que identificarse solas.

## Objetivos

1. **Consolas reales en pestañas**, con la shell del usuario y una compatibilidad igual a la de Terminal.app.
2. **Pestañas que se identifican solas:** un nombre automático `proyecto · actividad` y un color estable por proyecto.
3. **Barra de actividad y barra lateral** al estilo VS Code, con una vista que funciona: **Rutas** (favoritas y recientes).
4. **Límites de uso de Claude** en la barra superior, con la antigüedad del dato.
5. **Integración de shell:** marcas OSC 133 (inicio y fin de cada comando, con su código de salida), OSC 7 (carpeta actual) y la línea de comando que se está ejecutando.
6. **Entorno correcto al abrir desde el Dock:** el PATH y el idioma de la shell son los mismos que en una terminal normal.
7. **App instalable:** un `.app` para Apple Silicon que se abre desde el Dock o Spotlight.

## No objetivos (prototipos siguientes)

- Vistas de consolas abiertas, merge requests y pipelines, sesiones de Claude Code, puertos y sistema (`caffeinate` y el monitor de Claude Code).
- Avisos en la pestaña cuando Claude Code termina o pide permiso, y el botón "Explicar con Claude".
- Rama y estado de git por consola, y la barra de estado.
- Ícono en la barra de menú de macOS.
- Lista de consolas agrupada por proyecto y buscador rápido (⌘P).
- División de pantalla, restaurar las pestañas al reabrir, temas, pantalla de ajustes y actualización automática.
- Firma con Developer ID, notarización, Macs Intel, Windows y Linux.

## Anti-objetivos

El prototipo fracasa, aunque funcione, si:

- Una consola se siente peor que Terminal.app: vim, htop, ssh, colores de 24 bits, acentos y emoji, pegar, Ctrl-C, redimensionar o la latencia al escribir.
- La ventana se congela con mucha salida (`cat` de un archivo grande, `yes`).
- Toca los archivos de configuración del usuario (`.zshrc`, `.zprofile`, etc.) para instalar la integración de shell.
- Guarda secretos en archivos o los muestra.
- Una operación lenta (git, lectura de archivos) bloquea la ventana.

## Restricciones

- macOS 26 en Apple Silicon (arm64). La shell del usuario es zsh.
- El repo es público con licencia MIT: el código, los specs y los planes no llevan datos personales, rutas personales, nombres de dispositivos ni tokens.
- Los secretos viven solo en el Llavero de macOS. El prototipo 1 no usa ninguno.
- Claude Code se usa sin API. Los límites de uso salen del JSON que Claude Code le pasa a la statusline.
- Stack confirmado por el usuario: Electron + TypeScript + React + xterm.js + node-pty.

## Enfoques considerados

| Enfoque | A favor | En contra |
|---|---|---|
| **Electron + xterm.js + node-pty** (elegido) | Es el stack de la terminal de VS Code, Hyper y Tabby: la compatibilidad más probada y lo más rápido para iterar. Abundan los ejemplos. | Más memoria. `node-pty` es nativo y hay que recompilarlo para cada versión de Electron. |
| Tauri + xterm.js + `portable-pty` | Más liviano en memoria. | El PTY va en Rust y hay menos ejemplos. La interfaz igual es web. |
| Motor de terminal propio | Control total. | Todo el esfuerzo se iría en lo que ya existe. |

El usuario eligió Electron el 2026-11-20.

## Diseño

### Arquitectura

Tres capas:

- **Proceso principal (Node).** Es dueño de los PTY, del disco, de git y de la configuración.
  - `PtyManager`: crea, escribe, redimensiona y cierra PTY con `node-pty`. Informa el proceso en primer plano. Agrupa la salida y aplica control de flujo.
  - `ShellEnv`: arma la shell y el entorno de cada consola (shell de login, `ZDOTDIR` de la integración, `LANG`).
  - `ProjectResolver`: de una carpeta, deduce la raíz del proyecto y su nombre.
  - `Store`: favoritas, recientes y colores elegidos, en JSON.
  - `ClaudeLimits`: vigila el archivo con el JSON de la statusline y extrae los límites.
  - Manejadores de IPC que validan cada entrada.
- **Preload.** Expone con `contextBridge` una API mínima y tipada (`termia.pty`, `termia.routes`, `termia.limits`, `termia.projects`).
- **Interfaz (React).** Barra superior, barra de actividad, barra lateral, tira de pestañas y una instancia de xterm.js por consola, que sigue montada mientras está oculta. Las secuencias OSC se interpretan aquí, con los manejadores del parser de xterm.js.

### Consolas

- Cada consola es un PTY con la shell del usuario como **shell de login** (`-l`). La shell sale de `os.userInfo().shell`, con `/bin/zsh` de respaldo. No se usa `process.env.SHELL`, que puede no existir cuando la app se abre desde el Dock.
- Carpeta inicial: la de la consola activa al usar ⌘T, la ruta elegida al abrir desde Rutas, o la carpeta personal.
- Entorno: `TERM=xterm-256color`, `COLORTERM=truecolor`, `TERM_PROGRAM=TermIA`, y `LANG` según "Entorno al abrir desde el Dock".
- xterm.js con los addons `fit`, `webgl` (si WebGL falla, el renderer DOM), `unicode11` y `web-links`. Los enlaces se abren en el navegador solo si son `http` o `https`. Historial de 10 000 líneas.
- Atajos: ⌘T nueva consola, ⌘W cerrar, ⌘1 a ⌘9 ir a una pestaña, ⌘⇧[ y ⌘⇧] anterior y siguiente, ⌘C copiar (con selección), ⌘V pegar, ⌘K limpiar, ⌘B mostrar u ocultar la barra lateral.
- Cerrar una consola con un comando en curso pide confirmación. Se sabe por las marcas OSC 133 o porque el proceso en primer plano no es la shell. Cuando la shell termina, la pestaña se cierra.
- Cerrar una pestaña le manda `SIGHUP` a su shell, igual que Terminal.app: los trabajos de esa consola terminan con ella.
- **Una sola ventana.** Cerrar la última pestaña (o un `exit` en ella) deja una consola nueva en la carpeta personal: la app se cierra con ⌘Q o cerrando la ventana. Si esa consola de reemplazo termina sola en menos de 2 s (un `exit` en el `.zshrc`, por ejemplo), se cierra la ventana en vez de abrir consolas sin fin. ⌘Q con comandos en curso pide confirmación. No hay ⌘N en el prototipo 1.
- **Barra de título integrada:** `titleBarStyle: 'hiddenInset'`. La barra superior de TermIA lleva los botones de macOS a la izquierda y sirve para arrastrar la ventana.
- **Control de flujo:** el proceso principal agrupa la salida del PTY y la envía cada pocos milisegundos. Si la interfaz acumula demasiados bytes sin confirmar, pausa el PTY. La interfaz confirma cuando xterm.js terminó de escribirlos. Así `yes` no congela la ventana.

### Integración de shell (zsh)

- **Sin tocar los archivos del usuario.** TermIA trae su propia carpeta `shell/zsh/` con `.zshenv`, `.zprofile`, `.zshrc` y `.zlogin`, y arranca la shell con `ZDOTDIR` apuntando ahí. Guarda el `ZDOTDIR` original del usuario (o su carpeta personal) en `TERMIA_USER_ZDOTDIR`.
  - Cada archivo carga el archivo del mismo nombre del usuario.
  - Al final de `.zshrc` se restaura `ZDOTDIR` y se instalan los hooks.
  - Es la misma técnica que usa VS Code.
- Los hooks (`precmd` y `preexec`) emiten:
  - `OSC 133;A` al empezar el prompt, `OSC 133;C` cuando empieza un comando y `OSC 133;D;<código>` cuando termina.
  - El `precmd` de TermIA va primero, para leer el código de salida antes que los hooks del usuario. El `preexec` va al final.
  - `OSC 133;B` (fin del prompt) se omite. El prototipo no lo necesita y es lo que más choca con temas que reescriben `PS1` en cada prompt.
  - `OSC 7;file://<host><carpeta>` en cada prompt, con la ruta codificada como URL.
  - `OSC 633;E;<línea de comando>` en `preexec`, escapando `\`, `;` y los caracteres de control. Es la convención de VS Code.
- **El historial del usuario se conserva.** `/etc/zshrc` de macOS define `HISTFILE=${ZDOTDIR:-$HOME}/.zsh_history` antes de que corra el `.zshrc` de TermIA. Si `HISTFILE` quedó apuntando a la carpeta de TermIA, se corrige a la del usuario. Sin esto, el historial se escribiría dentro de la app y se perdería.
- Los prompts con temas (Powerlevel10k, Oh My Zsh) tienen que seguir viéndose igual. Se prueba con una configuración de fixture que define su propio `precmd` y su `PS1`, y a mano con una configuración real.
- Con otra shell, o si la integración falla, la consola funciona igual. Solo se pierden la carpeta y la línea de comando: el nombre usa el proceso en primer plano que informa `node-pty`.

### Marcas de comando

xterm.js pinta una grilla de caracteres, así que encerrar la salida de cada comando en una tarjeta, como en los mocks, exigiría un renderer propio. **El prototipo 1 usa la variante clásica de los mocks:** una marca de color en el margen izquierdo junto a cada comando. Es verde si salió con 0 y naranja si no. Al pasar el mouse muestra el código de salida y la duración. Se arma con los marcadores y decoraciones de xterm.js a partir de OSC 133. Las tarjetas quedan para más adelante, si se quieren.

### Pestañas que se identifican solas

- **Nombre:** `<proyecto> · <actividad>`.
  - **Proyecto:** el nombre de la raíz git que contiene la carpeta actual. Fuera de un repo, el nombre de la carpeta. En la carpeta personal, `~`.
  - **Actividad:** en el prompt, el nombre de la shell (`zsh`). Mientras corre un comando, su línea de comando (de `OSC 633;E`) recortada a unos 24 caracteres. Sin integración, el proceso en primer plano.
- **Renombrar a mano:** doble clic en la pestaña. El nombre queda fijo y deja de cambiar solo. Si se borra, vuelve el automático.
- **Color:** estable por proyecto. Sale de una paleta de 8 colores, elegido con un hash de la ruta de la raíz del proyecto. Una ruta favorita puede fijar su color. Mismo proyecto, mismo color, en las pestañas y en Rutas.
- **Aspecto:** un cuadrito de 8 px del color, el nombre del proyecto en ese color y `· actividad` en texto normal. La pestaña activa tiene fondo propio y una franja de 2 px arriba en el color de su proyecto. El nombre completo aparece al pasar el mouse.
- **Resolver el proyecto:** cuando OSC 7 informa una carpeta nueva, la interfaz le pregunta al proceso principal. Este corre `git -C <carpeta> rev-parse --show-toplevel` con un tiempo límite de 1,5 s y guarda el resultado por carpeta. La pestaña se actualiza cuando llega la respuesta.

### Barra de actividad y barra lateral

- **Barra de actividad** de 48 px con seis íconos: Consolas, Rutas, Merge requests, Sesiones de Claude, Puertos y Sistema. En el prototipo 1 solo funciona Rutas. Los demás aparecen deshabilitados, con el texto "más adelante" al pasar el mouse. Hacer clic en el ícono activo oculta la barra lateral, como en VS Code.
- **Barra lateral** de 280 px.
- **Vista Rutas:**
  - **Favoritas:** rutas fijadas por el usuario. El botón "+" agrega la carpeta de la consola activa. Cada una muestra su cuadrito de color, su nombre y la ruta abreviada con `~`. Con clic derecho: abrir en esta consola, elegir color, renombrar y quitar.
  - **Recientes:** las últimas 15 rutas distintas que informó OSC 7, sin las favoritas y con hace cuánto se usaron. Se guarda la raíz del proyecto si la carpeta está en un repo, para no llenar la lista de subcarpetas.
  - **Clic:** abre una consola nueva en esa ruta.
  - **⌘ clic:** si la consola activa está en el prompt (según OSC 133), le escribe `cd -- '<ruta>'` y Enter. Si hay un comando en curso o no hay integración, abre una consola nueva en esa ruta.
  - Una ruta que ya no existe aparece atenuada y, al hacer clic, ofrece quitarla.
- **Persistencia:** `favorites.json` y `recents.json` en la carpeta de datos de la app (`~/Library/Application Support/TermIA`). Escritura atómica (archivo temporal y `rename`). Al leer se valida el formato. Si está dañado, se renombra a `.bak` y se empieza vacío.

### Límites de Claude

- **Fuente:** el JSON que Claude Code le pasa a la statusline del usuario. Solo llega mientras hay una sesión de Claude Code abierta.
- **Configuración manual, una sola vez.** Se documenta en el README; TermIA nunca edita la statusline por su cuenta. Hay que agregarle al script de statusline una línea que guarde el JSON de forma atómica:

  ```sh
  termia_dir="$HOME/Library/Application Support/TermIA"
  mkdir -p "$termia_dir" \
    && printf '%s' "$input" > "$termia_dir/claude-statusline.json.tmp" \
    && mv "$termia_dir/claude-statusline.json.tmp" "$termia_dir/claude-statusline.json"
  ```

  `$input` es la variable donde el script guarda lo que recibe por la entrada estándar. Su nombre depende del script.
- **Lectura:** TermIA vigila el archivo con `fs.watch`, más una revisión cada 10 s por si el aviso falla. Si el archivo no existe o no trae los campos, muestra "sin dato".
  - Lee `.rate_limits.five_hour.used_percentage` y `.rate_limits.seven_day.used_percentage`.
  - Son números de 0 a 100, con decimales. Verificado el 2026-11-20 con una statusline real. Se acotan a 0–100 y se muestran redondeados.
  - Si vienen campos de reinicio (`resets_at`), los muestra al pasar el mouse. Verificado el 2026-11-20: llegan en segundos desde 1970. Igual se aceptan milisegundos o texto ISO, y se ignora cualquier otra cosa.
- **Presentación:** `Claude  5 h ▬▬ 42 %  7 días ▬▬ 18 %  dato de hace 3 min`.
  - La antigüedad sale de la fecha de modificación del archivo y se actualiza cada 30 s.
  - Si el dato tiene más de 5 h, la barra de 5 h se atenúa, porque esa ventana ya pudo reiniciarse.
  - Desde 80 % la barra cambia a color de advertencia.
- Del JSON solo se leen los límites. El resto (carpeta, modelo, costo) no se copia a ningún lado.

### Entorno al abrir desde el Dock

- La shell de cada consola es de login, así que carga el PATH de `/etc/zprofile` (`path_helper`) y de los archivos del usuario. Homebrew, Node y `claude` aparecen igual que en Terminal.app.
- **`LANG`:** una app abierta desde el Dock no lo recibe, y sin él los acentos se rompen. Si falta, se deduce del idioma del sistema (`es-CL` → `es_CL.UTF-8`). De respaldo, `en_US.UTF-8`.
- En el prototipo 1, el proceso principal solo necesita `git`, que está en `/usr/bin`. Las funciones que llamen a `claude` quedan para después y resolverán el entorno de la shell de login al arrancar.

### Seguridad

- **Interfaz:** `contextIsolation`, `sandbox`, sin `nodeIntegration`, preload con la API mínima, CSP estricta (solo `'self'`, sin contenido remoto), navegación y ventanas nuevas bloqueadas, y `shell.openExternal` solo para `http` y `https` validados.
- **IPC:** el proceso principal valida cada entrada: identificadores, tamaños, rutas absolutas sin caracteres de control y colores de la paleta.
- **Las rutas de OSC 7 no son confiables:** cualquier programa puede imprimir esa secuencia. Se validan como rutas absolutas, se decodifican con cuidado y solo se usan para mostrar y para `cd`.
- **`cd` seguro:** la ruta va entre comillas simples, escapando `'` como `'\''`. Se rechazan las rutas con saltos de línea u otros caracteres de control.
- Sin telemetría ni tráfico de red.
- Los fuses de Electron (sin `RunAsNode`, sin `NODE_OPTIONS`, sin argumentos de inspección) quedan a criterio de quien construye.

### Empaquetado

- `electron-builder`, objetivos `dir` y `dmg`, arm64, firma ad-hoc. Nombre `TermIA`, identificador `io.github.slackwero.termia`.
- Ícono provisorio.
- Instalación: copiar `TermIA.app` a `/Applications`. Se abre desde el Dock y Spotlight.

### Pruebas

- **Unitarias (Vitest):**
  - el nombre del proyecto y el de la pestaña;
  - la decodificación de OSC 7 y de `OSC 633;E`;
  - el hash de colores;
  - la lectura de los límites y su antigüedad;
  - la validación del `Store`;
  - las comillas del `cd`;
  - la deducción de `LANG`.
- **Integración (Vitest en Node):** arrancar zsh con la integración a través de `node-pty`, con una carpeta personal falsa, y comprobar que salen las secuencias OSC y que se cargaron los archivos del usuario.
- **De punta a punta (Playwright con Electron):** la app abre, aparece una consola, `echo hola` se ve, ⌘T abre otra pestaña y el nombre cambia mientras corre `sleep 2`.
- **Revisión manual:**
  - vim, htop y ssh;
  - colores de 24 bits, acentos y emoji;
  - pegar varias líneas, Ctrl-C y redimensionar;
  - `yes`, sin que se congele la ventana;
  - abrirla desde el Dock y comprobar que el PATH trae Homebrew;
  - el prompt del usuario intacto.

## Decide quien construye

- Las versiones de las librerías: las estables al momento de construir, fijadas exactas.
- La estructura de carpetas, el manejo de estado en React y las herramientas de lint y formato.
- La paleta exacta, los íconos (SVG en línea) y la tipografía monoespaciada.
- Los umbrales de agrupación y control de flujo, y los tiempos límite que no fija este documento.
- Si conviene WebGL o el renderer DOM.

## Decisiones de Claude que el usuario puede corregir

- Marcas en el margen en vez de tarjetas por comando (ver "Marcas de comando").
- Shell de login y deducción de `LANG`.
- La ubicación del archivo de límites y la línea manual en la statusline.
- Recientes guardan la raíz del proyecto, no cada subcarpeta.
- Al renombrar, el nombre queda fijo. Si se borra, vuelve el automático.
- La paleta de 8 colores elegidos por hash, con color fijo opcional para las favoritas.
- `OSC 133;B` se omite (ver "Integración de shell").
- Una sola ventana. Cerrar la última pestaña deja una consola nueva en la carpeta personal, y ⌘Q con comandos en curso pide confirmación.
- Cerrar una pestaña manda `SIGHUP`: sus trabajos terminan con ella.
- Barra de título integrada con `hiddenInset`.
