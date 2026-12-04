<div align="center">

<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/img/readme-logo-oscuro.png">
    <img src="docs/img/readme-logo-claro.png" alt="TermIA" width="340">
  </picture>
</h1>

**Todo tu trabajo de dev, en una sola terminal.**<br>
Consolas, editor, git, Claude Code, GitLab y tu música, juntos en una ventana para macOS.<br>
Hecha para que dejes de saltar entre apps. Gratis y de código abierto.

[![macOS 13+ con Apple Silicon](https://img.shields.io/badge/macOS_13%2B-Apple_Silicon-0b0d10?style=flat-square&logo=apple&logoColor=white&labelColor=353c46)](#requisitos)
[![Última versión](https://img.shields.io/github/v/release/slackwero/termia?style=flat-square&label=versi%C3%B3n&color=0b0d10&labelColor=353c46)](https://github.com/slackwero/termia/releases/latest)
[![Licencia MIT](https://img.shields.io/badge/licencia-MIT-0b0d10?style=flat-square&labelColor=353c46)](LICENSE)
[![Claude Code](https://img.shields.io/badge/Claude_Code-0b0d10?style=flat-square&logo=claude&logoColor=white)](#explicar-con-claude-code)
[![GitLab](https://img.shields.io/badge/GitLab-0b0d10?style=flat-square&logo=gitlab&logoColor=white)](#gitlab)
[![Spotify](https://img.shields.io/badge/Spotify-0b0d10?style=flat-square&logo=spotify&logoColor=white)](#música)
[![YouTube Music](https://img.shields.io/badge/YouTube_Music-0b0d10?style=flat-square&logo=youtubemusic&logoColor=white)](#música)

[![Página: slackwero.github.io/termia](https://img.shields.io/badge/P%C3%A1gina-slackwero.github.io%2Ftermia-0b0d10?style=for-the-badge&labelColor=353c46)](https://slackwero.github.io/termia/)
[![Descargar el .dmg o el .zip](https://img.shields.io/badge/Descargar-.dmg_%C2%B7_.zip-0b0d10?style=for-the-badge&logo=github&logoColor=white&labelColor=353c46)](https://github.com/slackwero/termia/releases/latest)
[![Instalar con un comando](https://img.shields.io/badge/Instalar-un_comando-4fd1c5?style=for-the-badge&logo=gnubash&logoColor=white&labelColor=353c46)](#instalar)

[Qué trae](#qué-trae) · [Requisitos](#requisitos) · [Instalar](#instalar) · [Consolas](#consolas-y-pestañas) · [Claude Code](#explicar-con-claude-code) · [GitLab](#gitlab) · [Música](#música) · [Configuración](#configuración) · [Privacidad](#privacidad-y-seguridad)

</div>

El nombre junta tres palabras: **Term**inal, **IA** (inteligencia artificial) y **mía**, porque está hecha a la medida de quien la usa.

![TermIA con dos consolas y la vista GitLab: los MRs y pipelines de los repos de cada consola, con un job fallido listo para «Ver log» o «Explicar»](docs/capturas/gitlab.png)

## Qué trae

- **Consolas reales en pestañas** que se identifican solas (`proyecto · lo que corre`), con su color por proyecto y una marca por comando según cómo terminó. [Más](#consolas-y-pestañas)
- **Reabrir las consolas** como estaban al cerrar TermIA, y retomar Claude Code donde corría. [Más](#reabrir-las-consolas)
- **Sugerencias en línea** aprendidas de tu historial, en texto tenue, que Tab acepta. [Más](#sugerencias-en-línea)
- **Barra de estado con git:** rama, cambios, adelante y atrás, operación en curso y el pipeline de la rama. [Más](#barra-de-estado-y-git)
- **Explorador, editor y búsqueda global** con ripgrep, en un panel junto a las consolas. [Más](#panel-de-herramientas)
- **Con tu Claude Code:**
  - **Explicar** el último error ([más](#explicar-con-claude-code));
  - **avisos** por pestaña y en el Dock cuando Claude te necesita o termina ([más](#avisos-de-claude-code));
  - sus **sesiones** para retomarlas ([más](#sesiones-de-claude-code));
  - los **límites de uso** de tu plan en la barra superior ([más](#límites-de-uso-de-claude)).
- **GitLab:** lo que se mueve en los repos de tus consolas, es decir, MRs, pipelines, jobs, logs y hallazgos de seguridad, con un aviso cuando termina un pipeline. [Más](#gitlab)
- **Puertos:** qué escucha en tu Mac y dónde, y lo que expone tu router si lo configuras. [Más](#puertos)
- **Sistema:** mantener la Mac despierta, quién más la mantiene despierta y tus servicios, también desde la barra de menú. [Más](#sistema-y-barra-de-menú)
- **Música:** lo que suena en Spotify o YouTube Music, con sus controles, en la barra superior. [Más](#música)
- **Secretos desde el Llavero de macOS,** cargados solo en la consola que los pide y fuera de tu historial. [Más](#secretos)

## Requisitos

Para usar TermIA no hace falta instalar ningún lenguaje: Node.js, ripgrep y el adaptador de música van dentro de la app. Lo básico:

- Una **Mac con Apple Silicon** (M1 o más nueva) y **macOS 13 (Ventura)** o más nuevo.
- **zsh,** la shell de macOS. Con otra shell TermIA funciona, pero sin la carpeta de cada consola, sus comandos ni las sugerencias.
- **git,** para la barra de estado, el explorador y los repos de la vista GitLab. Viene con las herramientas de línea de comandos de Xcode (`xcode-select --install`).

Lo demás depende de las funciones que uses. Sin ellas, el resto de TermIA funciona igual:

| Para | Necesitas |
| --- | --- |
| Explicar, avisos y sesiones | [Claude Code](https://claude.com/claude-code) con tu sesión iniciada y `claude` en el PATH de tu shell. Los avisos piden la versión 2.1.295 o más nueva. No hace falta una API key. |
| Límites de uso | Una línea en tu script de statusline de Claude Code ([cuál](#límites-de-uso-de-claude)). |
| GitLab | Una cuenta de **gitlab.com** (no funciona con un GitLab propio) y una de dos: una aplicación OAuth que creas una vez en tu cuenta, con su Application ID en `config.json` ([cómo](#gitlab)), o un token personal con `read_api` guardado en el Llavero con `termia-secreto`. Los hallazgos de seguridad necesitan GitLab Ultimate. |
| Música | La app de Spotify, o YouTube Music instalada desde music.youtube.com con Chrome. |
| Router, en Puertos | Tus comandos para leer y cambiar el reenvío de puertos de tu router, en `puertos.reenvio` de `config.json` ([cómo](#configjson)). |
| Servicios, en Sistema | Tus comandos de estado, encender y apagar, en `servicios` de `config.json` ([cómo](#configjson)). |

TermIA no trae IA propia: lo de Claude usa el Claude Code que tú instalas, con tu cuenta y tu plan.

## Instalar

TermIA no está firmada con un Developer ID de Apple ni notarizada. Por eso hay tres formas de instalarla. La primera es la más simple.

### Con un comando

En Terminal (o en cualquier terminal que no sea TermIA):

```sh
curl -fsSL https://raw.githubusercontent.com/slackwero/termia/main/scripts/instalar-desde-github.sh | bash
```

El script ([léelo antes, si quieres](scripts/instalar-desde-github.sh)) hace esto:
1. comprueba que tu Mac cumple los requisitos y que TermIA no está abierta;
2. baja el `.zip` del último release y comprueba su suma SHA-256;
3. copia `TermIA.app` a `/Applications` y la abre.

Lo que baja `curl` no queda marcado como descargado de internet, así que macOS no pregunta al abrirla. El mismo comando sirve para actualizar.

### Con el .dmg

1. Baja `TermIA-<versión>-arm64.dmg` del [último release](https://github.com/slackwero/termia/releases/latest).
2. Ábrelo y arrastra TermIA a Aplicaciones.
3. Abre TermIA. macOS dice que no puede verificar al desarrollador: cierra el aviso.
4. Ve a **Ajustes del Sistema › Privacidad y seguridad**. Abajo aparece «Se bloqueó TermIA…»: pulsa **Abrir de todas formas** y confirma. macOS lo recuerda para las próximas veces.

Desde macOS 15, el clic derecho › Abrir ya no salta este aviso. Si el botón no aparece, puedes quitar la marca de descarga a mano:

```sh
xattr -dr com.apple.quarantine /Applications/TermIA.app
```

### Desde el código

Necesitas Node.js 22 o más nuevo y las Command Line Tools de Xcode (`xcode-select --install`), que compilan `node-pty`.

```sh
git clone https://github.com/slackwero/termia.git
cd termia
npm install
npm run dist
cp -R release/mac-arm64/TermIA.app /Applications/
```

La app compilada en tu Mac lleva una firma ad-hoc y abre sin avisos.

### Desinstalar

Borra `/Applications/TermIA.app`. Tus ajustes, consolas guardadas y favoritas están en `~/Library/Application Support/TermIA/`. Los secretos de TermIA están en el Llavero, como ítems `termia:<nombre>`, y se listan con `termia-secreto lista` antes de desinstalar.

## Consolas y pestañas

![La vista Consolas, con dos consolas agrupadas por proyecto, su rama y la consola activa](docs/capturas/consolas.png)

- **Pestañas que se identifican solas:**
  - Cada pestaña muestra `proyecto · lo que corre`, por ejemplo `termia · npm run dev`.
  - Cada proyecto tiene su color, el mismo en todas sus pestañas. Dos proyectos abiertos a la vez no comparten color mientras alcancen los 8 de la paleta.
  - Con doble clic le pones un nombre fijo.
  - Cerrar la última pestaña (con la X, ⌘W o `exit`) cierra TermIA, salvo que lo cambies en Configuración. Si queda un archivo abierto en el editor, TermIA sigue con él.
- **Marcas de comando:** una marca verde o naranja junto a cada comando, según cómo terminó. Al pasar el mouse muestra el código de salida y la duración.
- **Historial de carpetas:**
  - **Favoritas** (con su color) y **recientes**.
  - Un clic abre una consola nueva en esa carpeta.
  - ⌘ clic hace `cd` en la consola activa, o abre una consola nueva si está ocupada.
  - Con clic derecho en una reciente, «Agregar a Favoritas» o «Abrir en esta consola».
- **Confirmación** al cerrar una pestaña o salir de la app con comandos en curso.
- **Una app como cualquier otra:** se abre desde el Dock o Spotlight, con el mismo PATH e idioma que una terminal normal.

## Reabrir las consolas

Al cerrar TermIA entera y volver a abrirla, vuelven las pestañas que había, en el mismo orden:

- cada consola en su carpeta, con su nombre manual y fijada si lo estaba;
- los archivos que estaban abiertos en el editor y la pestaña Configuración;
- la pestaña activa sigue activa, y los colores de los proyectos vuelven iguales.

**Claude Code se retoma solo.** Donde corría Claude al cerrar, la consola escribe `claude --resume <sesión>` en su primer prompt. La sesión de cada consola sale de los archivos de Claude Code (`~/.claude/sessions/`).

**Lo que había en pantalla no se guarda,** porque puede traer secretos. Lo guardado vive en `consolas.json`. En Configuración › Al cerrar y abrir se apaga por separado reabrir las consolas y retomar Claude.

## Sugerencias en línea

Mientras escribes en una consola, aparece en texto tenue el resto probable del comando. Con el prompt vacío, justo después de un comando, aparece lo que suele venir después: `mkdir carpeta1` → `cd carpeta1`.

```
~/proyectos ❯ git com█mit -m "arreglo del login"      (lo tenue, después del cursor)
```

- **Aceptar:**
  - **Tab** acepta la sugerencia si hay una a la vista; si no, completa como siempre;
  - **→ y Fin** también la aceptan, con el cursor al final de la línea;
  - aceptar solo pone el texto: **nunca ejecuta**. Enter corre solo lo que escribiste.
- **De dónde sale:**
  - **del historial de zsh:** qué vino después de cada comando, también reusando su argumento (`mkdir <x>` → `cd <x>`). Un par se usa solo si apareció al menos 2 veces; gana el más frecuente;
  - **de reglas fijas de respaldo:** `mkdir`, `git clone`, `python -m venv` y `git switch -c`;
  - **mientras escribes,** de la línea más reciente del historial que empieza igual.
- **Nunca un secreto:** no se aprende ni se sugiere una línea con pinta de token (ver [Secretos](#secretos)), ni líneas de varias líneas.
- Las consolas de TermIA escriben el historial al momento (`INC_APPEND_HISTORY`), así lo de una consola sirve en las otras. La flecha ↑ no cambia.
- Todo corre dentro de zsh, sin red ni Claude. Se apaga en Configuración › Terminal › Sugerencias en línea.

## Barra de actividad

Cada ícono abre su vista en la barra lateral, y un clic en el ícono de la vista abierta la oculta. También la ocultan y la muestran el botón de arriba a la izquierda y ⌘B. Su ancho se cambia arrastrando su borde derecho (o con las flechas, con el borde enfocado), TermIA lo recuerda, y un doble clic en el borde vuelve al ancho inicial. Las vistas son seis: **Consolas**, **Historial**, **GitLab**, **Sesiones de Claude Code**, **Puertos** y **Sistema**.

La vista **Consolas** lista las consolas agrupadas por proyecto, con su color, un ícono (el de Claude Code si está corriendo en ella, o `>_`), su nombre, el estado de Claude Code en la esquina del ícono, la rama y el comando en curso. Un clic activa la consola. Al pasar el mouse aparecen ⋮ y ×: la × la cierra y ⋮ abre su menú, que también sale con clic derecho en la fila o en la pestaña. El menú tiene Fijar pestaña, Copiar rama, Copiar carpeta, Abrir en Finder (la carpeta en la que está la consola), Renombrar pestaña, Cerrar pestaña y el color del proyecto, que TermIA recuerda. Las consolas fijadas van primero en la tira, con un alfiler, y arriba en la vista, bajo «Fijadas». Los menús se recorren también con el teclado: las flechas, Inicio y Fin pasan de una opción a otra, y Escape los cierra.

## Barra de estado y git

Bajo la consola activa hay una barra de estado con:

- la **rama** (o `HEAD` con el commit corto si estás en un commit suelto);
- los **cambios** (un punto con el total; al pasar el mouse se ven los preparados, los sin preparar y los sin seguimiento);
- **adelante y atrás** contra la remota (`↑N`, `↓N`);
- la **operación en curso** (rebase con su paso, merge, cherry-pick, revert o bisect) y los **conflictos** sin resolver;
- el **pipeline de la rama** y su MR, si el repo está en gitlab.com y conectaste la vista GitLab;
- la carpeta actual y el resultado del **último comando**, con su código de salida y duración.

TermIA consulta `git status` fuera de la interfaz, con un tiempo límite de 3 s y sin tomar bloqueos opcionales ni ejecutar el monitor de archivos de un repo ajeno. Si en un repo enorme vence el tiempo, muestra solo la rama, con la marca «estado incompleto» (sin cambios ni remota, que en ese caso se desconocen), y no vuelve a consultarlo durante 60 s. Se actualiza en cada prompt, al activar una pestaña y al volver a la ventana, y mientras la ventana tiene el foco, cada 5 s.

## Panel de herramientas

![El panel de herramientas con el explorador del proyecto y un archivo abierto en el editor](docs/capturas/editor.png)

Un panel entre la barra lateral y la consola, con un **Explorador** y una **Búsqueda** del proyecto de la pestaña activa, y un editor en pestañas junto a las consolas. Se abre y se cierra con el botón de herramientas de la barra superior o con ⌥⌘B (Ver, Panel de herramientas). Su ancho se cambia arrastrando su borde (o con las flechas, con el borde enfocado), TermIA lo recuerda y un doble clic en el borde vuelve al ancho inicial.

- **Proyecto:** si la pestaña activa es una consola, la raíz de su repo git o, fuera de uno, su carpeta actual. Si es un editor, el proyecto de ese archivo. Un `cd` dentro del mismo repo no cambia el panel.
- **Carpetas demasiado amplias:** si la raíz sería `/`, tu carpeta personal, una carpeta que la contiene o algo dentro de `~/Library`, el panel no la abre y dice «Abre una consola dentro de una carpeta de proyecto». Así no recorre todo tu home, no dispara los permisos de privacidad de macOS y no se edita por accidente algo como `~/.ssh`. Una carpeta normal dentro del home que no es un repo sí se abre.
- **Solo dentro del proyecto:** lo que se lista, se lee, se vigila y se guarda está siempre dentro de la raíz. Un enlace simbólico que apunta afuera se muestra marcado, pero no se abre.

### Explorador

El árbol carga cada carpeta al desplegarla (`node_modules` no cuesta nada hasta que se abre), con carpetas primero y los archivos ocultos incluidos. Lo que git ignora va en cursiva y más tenue; fuera de un repo no se marca nada. Se mantiene al día solo cuando algo cambia en una carpeta desplegada. Un clic abre el archivo en el editor; el clic derecho ofrece copiar la ruta (absoluta o relativa), mostrarla en Finder o escribirla en la consola. Con el teclado, las flechas se mueven, → y ← despliegan y pliegan, y Enter abre.

### Editor

Un archivo se abre en una pestaña junto a las consolas, con números de línea, colores de sintaxis, buscar y reemplazar dentro del archivo (⌘F) e ir a una línea. La barra de abajo muestra los atajos (⌘S Guardar, ⌘W Cerrar, ⌘F Buscar, ⌘Z Deshacer), y cada uno también funciona con un clic.

- **Guardar con ⌘S.** Un punto en la pestaña marca los cambios sin guardar, y cerrar la pestaña, la ventana o salir de TermIA con cambios pendientes pregunta antes. El archivo se guarda como venía: mismos finales de línea (LF o CRLF; si venían mezclados, al editar se unifican con el de la mayoría), mismo salto de línea final y mismos permisos. Se escribe en un temporal y se renombra, así que nunca queda a medias. La excepción son los archivos con enlaces duros: un enlace duro es el mismo archivo con otro nombre, así que se escriben en su lugar, como hace vim (renombrar los separaría de sus otros nombres), y esos otros nombres ven el cambio. Si el contenido crece, primero se escribe la parte nueva, así un disco lleno falla antes de pisar lo que había. Un archivo de solo lectura se abre, pero ⌘S no lo reemplaza: el aviso «El archivo es de solo lectura.» lo dice sobre el editor.
- **Conflictos:** si Claude, la consola u otro programa cambian el archivo, la pestaña sin cambios tuyos se recarga sola. Si tenías cambios sin guardar, un aviso sobre el editor ofrece **Recargar** (descarta lo tuyo) o **Mantener el mío**. Guardar nunca pisa en silencio un cambio de fuera, y si el archivo se borra, ⌘S lo vuelve a crear.
- **Límites del editor:** no se abren para editar los archivos de más de 2 MB, los binarios o que no sean UTF-8, ni los que existen pero no se pueden leer (sin permiso, por ejemplo: «No se pudo leer el archivo.»); en su lugar la pestaña lo explica y ofrece mostrarlo en Finder. Este tope es propio del editor y no depende de la búsqueda.

### Búsqueda global

⇧⌘F abre la búsqueda con el foco en el campo, y usa como búsqueda el texto seleccionado del editor, si lo hay. Busca mientras escribes, con dos interruptores: **Aa** (distinguir mayúsculas) y **.\*** (expresión regular; apagado busca el texto literal). Los resultados se agrupan por archivo, con lo encontrado resaltado, y un clic abre el archivo con esa coincidencia seleccionada.

- Dentro de un repo respeta `.gitignore`; fuera de uno no hay nada que respetar y busca en todo. Incluye los archivos ocultos y salta `.git`, los binarios y los archivos de más de 2 MB (el tope de la búsqueda es otro, propio de ripgrep: coincide en valor con el del editor, pero cada uno se cambia por separado, así que un archivo que se puede abrir y uno en el que se puede buscar son preguntas distintas).
- Muestra hasta 2000 coincidencias (lo avisa) y se corta a los 20 s o si ripgrep devuelve más de 32 MB. Una línea demasiado larga (de un archivo minificado, por ejemplo) no se muestra, y se avisa. Una expresión regular inválida se avisa bajo el campo.
- **ripgrep viene incluido** en la app (`@vscode/ripgrep`, en una versión exacta): no hay que instalar nada. Se lanza sin shell, con tiempo y salida acotados, y se cancela al escribir de nuevo o al cerrar TermIA.

## Explicar con Claude Code

Cuando un comando sale con un código distinto de 0 (salvo 130, Ctrl-C), la barra de estado ofrece **Explicar**, también con ⇧⌘E. TermIA le manda a Claude Code el comando, el código de salida, la carpeta y las últimas líneas de la salida (hasta 200 líneas o 12 000 caracteres), y muestra la explicación en un panel con los botones Copiar y Cerrar. Usa tu inicio de sesión de Claude Code, sin API key.

- **Los secretos se ocultan antes de enviar:** tokens conocidos (`glpat-`, `ghp_`, `sk-ant-`, `AKIA…`, JWT y otros), claves privadas, encabezados `Authorization` y valores de `token=`, `password=` o `secret=` se reemplazan por `[oculto]`. El texto también se limpia de secuencias ANSI y caracteres de control.
- **Claude corre sin herramientas ni servidores MCP:** `claude -p --tools ""` con `--no-session-persistence`, en una carpeta vacía de TermIA, así que solo lee lo que se le manda y no deja una sesión en la lista.
- Una explicación a la vez, con un tiempo límite de 120 s y un botón para cancelar. Al salir de la app se mata el proceso.
- Si `claude` no está en el PATH de tu shell de login, el panel lo dice.

## Avisos de Claude Code

Si corres Claude Code en varias consolas, la pestaña de cada una muestra en qué está:

- **Punto ámbar:** te necesita. Pide permiso, te hace una pregunta o necesita que inicies sesión.
- **Punto verde:** terminó, y todavía no miraste esa consola.
- **Punto rojo:** terminó con un error.
- **Punto gris tenue:** está trabajando.

Si Claude te necesita, termina o falla en una consola que no tienes a la vista, porque estás en otra pestaña o en otra app, TermIA muestra una notificación de macOS con sonido. Un clic en ella te lleva a esa consola. El ícono del Dock muestra cuántas consolas te esperan. La pestaña también usa el título de la sesión de Claude como nombre.

TermIA usa el protocolo con el que Claude Code 2.1.295 o posterior informa su estado a la terminal: no instala hooks ni toca `~/.claude`. Algunas cosas que conviene saber:

- `CLAUDE_CODE_DISABLE_TERMINAL_TITLE=1` lo apaga.
- Dentro de tmux, Claude Code no informa su estado.
- La primera notificación puede pedirte permiso a macOS. El número del Dock usa ese mismo permiso: si lo niegas, tampoco aparece.
- Hay un máximo de una notificación cada 5 segundos por consola y 6 por minuto en total.

## Sesiones de Claude Code

La vista lista las sesiones del proyecto de la consola activa, de la más reciente a la más antigua, con su título, hace cuánto se usó, la rama y la carpeta. Un interruptor muestra las de todos los proyectos. Un clic abre una consola nueva en la carpeta de la sesión y, cuando aparece el primer prompt, escribe `claude --resume <id>`.

Se leen de `~/.claude/projects/`, solo el final de cada `.jsonl` (y el principio si falta el título), así que no pesan las sesiones largas. Una línea cortada porque la sesión se está escribiendo se ignora. Se muestran hasta 50 por proyecto y 100 en total.

## Límites de uso de Claude

Claude Code le pasa los límites de uso de tu plan a la statusline, y solo mientras hay una sesión abierta. Para que TermIA los vea, agrega esta línea a tu script de statusline (`$input` es la variable donde tu script guarda lo que recibe por la entrada estándar; el nombre depende de tu script):

```sh
case "$input" in *'"rate_limits"'*)
  termia_dir="$HOME/Library/Application Support/TermIA"
  { mkdir -p "$termia_dir" \
    && printf '%s' "$input" > "$termia_dir/claude-statusline.json.$$" \
    && mv "$termia_dir/claude-statusline.json.$$" "$termia_dir/claude-statusline.json"; } 2>/dev/null || true
  ;;
esac
```

Solo guarda cuando Claude Code manda los límites. Una sesión recién abierta no los trae hasta su primera respuesta y, si guardara igual, TermIA perdería el último dato al reiniciarse. Cada proceso usa su propio archivo temporal, así que dos sesiones de Claude Code no se pisan, y si algo falla tu statusline sigue igual.

Si llega un archivo sin alguna ventana, TermIA conserva lo último que sabía de ella. Cuando pasa la hora de reinicio de una ventana, la muestra en 0 % sin esperar un dato nuevo.

TermIA solo lee los porcentajes de uso de ese archivo. Nunca edita tu statusline.

## GitLab

La vista GitLab muestra **lo que se mueve en los repos de tus consolas abiertas**, no una lista global: si no estás trabajando en un repo, no aparece.

- **Un grupo por carpeta de consola abierta.** Si varias consolas comparten carpeta, van juntas. El grupo de la consola activa va primero y abierto; los demás van plegados, con un resumen («3 repos · ✗ 1 falló»). Cada grupo y cada repo se pliegan y despliegan con un clic en su nombre, y TermIA recuerda lo que elegiste.
- **Qué repos van con cada consola:**
  - **el de su carpeta**, si su remote es de gitlab.com;
  - **los que tocó Claude Code en esa consola** en las últimas 12 horas, también con sus subagentes. TermIA lee en local la conversación de la sesión de Claude que corre en esa consola (`~/.claude/projects/…`) y saca solo las referencias: proyectos de las herramientas de GitLab, archivos leídos o editados, y carpetas de `cd` y `git -C`. Nada del contenido sale de tu Mac ni se guarda;
  - **los que sigues a mano**, con «+ Seguir otro repo…» en la vista o «Seguir repo de GitLab…» en el ⋮ de Consolas. La × deja de seguir un repo, incluido uno que tocó Claude, en esa carpeta. Lo que haces a mano se guarda en `gitlab-seguimiento.json`.
- **De cada repo:**
  - tus MRs abiertos (de los que eres autor o asignado) y el MR de la rama de tu clon, con su estado según GitLab («listo para merge», «faltan aprobaciones», «con conflictos»…);
  - el último pipeline de cada MR;
  - tus pipelines de las últimas 24 horas, incluido el que corre en la rama destino al aceptar un MR.
- **Cada pipeline** muestra su estado, cuántos jobs van y en qué etapa, o hace cuánto terminó. Al desplegarlo se ven sus etapas, sus jobs y sus pipelines hijos.
- **Un job que falló** trae dos botones:
  - **Ver log** abre el final del log (los últimos 256 KiB) en una pestaña de solo lectura, sin colores ni secretos;
  - **Explicar** se lo pasa a Claude Code, como «Explicar el último error».
- **Hallazgos de seguridad** del pipeline, por severidad, cuando GitLab los da (necesita GitLab Ultimate). Se cuentan hasta 1000. Cada uno abre su vulnerabilidad en GitLab o, si no tiene, la pestaña de seguridad del pipeline.
- **Barra de estado:** junto a la rama, el estado del último pipeline de esa rama y su MR. Un clic abre la vista con ese pipeline desplegado.
- **Aviso al terminar un pipeline** que TermIA vio corriendo: «pasó», «falló» o «se canceló». Un clic en el aviso abre la vista con ese pipeline desplegado. Se apaga en Configuración › GitLab.
- Se consulta cada 15 s si algo corre y cada 60 s si no, solo con la ventana al frente. Para los avisos, TermIA vigila además los pipelines que vio corriendo, aunque la ventana esté oculta. **Actualizar** trae todo de nuevo.
- Hay como máximo 8 repos por consola y 24 en total, repartidos entre las consolas; el resto queda en «y N repos más».

**Conectar con OAuth.** TermIA usa una aplicación OAuth registrada en tu cuenta de gitlab.com. Créala una vez en **Preferencias › Applications** (`https://gitlab.com/-/user_settings/applications`):

- **Redirect URI:** `http://127.0.0.1:7181/callback`
- **Confidential:** desmarcado (TermIA es una app de escritorio y usa PKCE, sin secreto)
- **Scopes:** al menos `read_api`

Copia el **Application ID** a `gitlab.aplicacion` de `config.json` (el secreto no se usa). Después, **Conectar** abre GitLab en tu navegador, donde ya tienes la sesión iniciada; al aprobar, GitLab vuelve a `127.0.0.1:7181`, TermIA guarda la conexión y pasa al frente.

- TermIA pide solo `read_api`.
- El token de acceso dura 2 horas y vive solo en memoria. TermIA lo renueva sola con el refresh token, que guarda en el Llavero (`termia:gitlab-oauth`) por la entrada estándar de `security`, nunca como argumento. Si GitLab deja de aceptarlo, la vista ofrece **Conectar** otra vez.
- El servidor de retorno escucha solo en `127.0.0.1`, acepta solo la vuelta de esta conexión y se cierra al terminar o a los 5 minutos.
- Los tokens solo se mandan a gitlab.com y las consultas no siguen redirecciones. Nunca llegan a la interfaz, a un archivo ni a un registro.
- **Desconectar** borra solo lo que la vista está usando: la conexión OAuth (que antes revoca en GitLab) o, si no hay, el token personal de respaldo. La confirmación dice cuál.

Si te cambias de vista mientras esperas la autorización en el navegador, al volver el aviso y **Cancelar** siguen ahí. Un error en la sección `gitlab` de `config.json` (un Application ID mal escrito, por ejemplo) se muestra en la propia vista.

**Respaldo con un token personal.** Sin conexión OAuth, si guardaste un token con `termia-secreto guardar gitlab GITLAB_TOKEN` (basta `read_api`), la vista lo usa y ofrece **Conectar con OAuth**.

## Puertos

La vista tiene tres secciones, de lo que más importa a lo que menos:

- **Router** (si configuras `puertos.reenvio` en `config.json`): lo que está expuesto a internet. Las reglas se leen una sola vez, al abrir la vista por primera vez, porque el comando tarda varios segundos y entra al router; después se muestra esa lectura con su hora y **Volver a leer** la repite. Cada regla dice si apunta a **esta Mac** o a **otro equipo** y, si apunta aquí, si algo escucha en su puerto interno. Las protegidas llevan un candado y TermIA nunca les ofrece cerrar; las demás tienen **Cerrar**, con confirmación.
- **Tuyos:** lo que lanzaste. Lo que corre en una consola de TermIA (un clic lleva a la consola), lo que lanzaste desde cualquier terminal y tus contenedores de Docker, con su nombre y su imagen.
- **Apps** y **macOS**, plegadas, con un resumen de nombres: programas instalados (Claude Code, tu editor, el cliente de Google Drive…) y servicios de macOS como el Receptor AirPlay.

Cada puerto dice dónde escucha: **visible en tu red** (todas las interfaces), **solo esta Mac** o una dirección concreta. Los puertos se leen con `lsof` cada 5 s mientras la vista está abierta y la ventana tiene el foco; en cada lectura, si algún puerto lo escucha el backend de Docker, también corre `docker ps` (así que `docker ps` corre cada 5 s mientras la vista está abierta y haya puertos de Docker).

Cada fila tiene a lo más una acción, siempre con confirmación:

| Sección | Acción |
|---|---|
| Tuyos (consola o terminal) y Apps | **Terminar** el proceso |
| Tuyos (Docker) | **Detener** el contenedor (`docker stop`) |
| macOS | ninguna |

TermIA nunca ofrece terminar el backend de Docker: escucha por todos los contenedores, y terminarlo los apagaría a todos. Si `docker` no está o no responde, esos puertos quedan en Apps como «Docker», sin acción. Un contenedor creado con `--link` se muestra y se detiene por su nombre propio, no por sus alias. **Terminar** vuelve a leer los puertos antes de mandar la señal y se niega si ese PID ya no es el proceso del puerto que viste (el sistema reutiliza los PID).

**Abrir un puerto en el router.** Escribes el número en **Abrir un puerto**. La confirmación ("Esto expone el puerto N de esta Mac a internet") dice qué escucha hoy en ese puerto, o que nada escucha, o que escucha solo en esta Mac y el router no le va a llegar sin un relé. Si una regla protegida cubre el puerto, TermIA lo dice y no lo abre. Al terminar se muestra la salida del comando y, si trae una URL, un botón para copiarla; esa salida se conserva al salir de la vista y volver, hasta la siguiente lectura. Si la lectura previa de las reglas falla, el error dice que el puerto no se abrió.

El comando `listar` debe imprimir una regla por línea, con el formato `ON|OFF <protocolo> <externo> -> <ip>:<interno> <nombre>` y `[protegida]` al final si corresponde. Las líneas que no siguen ese formato se muestran tal cual. A `abrir` y `cerrar` solo se les pasa un número de puerto ya validado, nunca texto libre. Si `puertos.reenvio` de `config.json` tiene un error, la vista lo muestra en lugar de parecer que simplemente no está configurado.

## Sistema y barra de menú

La vista **Sistema** tiene:

- **Mantener la Mac despierta:** un interruptor que lanza su propio `caffeinate -dims -w <pid de TermIA>`. Si TermIA termina o se cae, el `caffeinate` se apaga solo.
- **Quién más la mantiene despierta:** lee `pmset -g assertions` y muestra cada proceso, qué impide y desde cuándo. Para los `caffeinate` dice quién los lanzó. Solo los huérfanos (su padre es launchd) tienen el botón **Terminar**, con confirmación: así no se toca el de Claude Code ni el de otros programas.
- **Servicios propios**, definidos en `config.json`: estado (se consulta cada 30 s mientras la ventana tiene el foco, y se vuelve a leer `config.json` al abrir la vista), encender, apagar y un botón Detalle que muestra lo que imprime el comando. Cada acción tiene un tiempo límite y, si vence, se mata el grupo de procesos completo.

El **ícono de la barra de menú** de macOS muestra el porcentaje de la ventana de 5 h de Claude. Su menú tiene los límites de Claude, el interruptor de la Mac despierta, cuántos otros programas la mantienen despierta, los servicios con su estado y las opciones Abrir TermIA y Salir. El ícono vive mientras vive la app: cerrar la ventana no la deja en segundo plano.

## Música

Si Spotify o YouTube Music (la app que se instala desde music.youtube.com con Chrome) están abiertos con una canción, la barra superior muestra ⏮ ⏯ ⏭, el nombre y la barra del tiempo. Un clic en la barra salta ahí, el círculo se arrastra (la canción salta al soltar) y, con la barra enfocada, ← y → mueven 5 s. Si el nombre no cabe, se desplaza solo, salvo con «Reducir movimiento» de macOS. En una ventana angosta se esconden primero los tiempos, después la barra y después el nombre. Si ninguna de las dos está abierta, no se muestra nada: TermIA nunca las abre.

- **Spotify** se lee y se controla con AppleScript. La primera vez macOS pide permiso («TermIA quiere controlar Spotify»). Si lo niegas, la barra dice «Spotify sin permiso», y un clic abre Ajustes del Sistema › Privacidad y seguridad › Automatización.
- **YouTube Music** se lee del "Ahora suena" de macOS con [mediaremote-adapter](https://github.com/ungive/mediaremote-adapter), que viene en `vendor/` (ver `vendor/mediaremote-adapter/ORIGEN.md`) y se compila con `npm run build`. Ese "Ahora suena" lo comparten todas las apps, así que los botones de YouTube Music solo actúan si es YouTube Music lo que macOS tiene como "Ahora suena". Si es otra app (un video, una llamada), quedan desactivados y lo explican. Con YouTube Music en pausa, la barra del tiempo no se mueve.
- **Solo esas dos apps:** un video en una pestaña de Chrome, Safari o Apple Music no aparecen.

## Secretos

Para probar un script que necesita un token, por ejemplo `GITLAB_TOKEN`, no hace falta escribir `export GITLAB_TOKEN=…`: esa línea quedaría en tu historial con el token a la vista. TermIA guarda el token en el Llavero de macOS y lo carga solo en la consola donde lo pides.

```sh
termia-secreto guardar gitlab GITLAB_TOKEN   # security te pide el valor, sin mostrarlo
termia-secreto cargar gitlab                 # exporta GITLAB_TOKEN en esta consola
termia-secreto descargar                     # lo quita (o: descargar gitlab)
termia-secreto lista                         # qué secretos de TermIA hay en el Llavero
termia-secreto borrar gitlab                 # lo borra del Llavero, con confirmación
```

- **Una consola a la vez.** El secreto vale en la consola donde lo cargaste y en los programas que lances desde ella. Las otras consolas no lo tienen, y al cerrar la consola desaparece.
- **Hasta 32 secretos por consola.** Con más, la llave de la pestaña dejaría de actualizarse, así que `cargar` se niega y te dice qué descargar.
- **La llave de la pestaña.** Mientras haya secretos cargados, la pestaña muestra una llave con sus nombres (nunca el valor). Desde ella se descargan.
- **El valor no pasa por TermIA.** Va de `/usr/bin/security` a la shell. Cada secreto es una contraseña genérica del llavero de sesión, con el servicio `termia:<nombre>` y la variable como cuenta. Si creas el ítem a mano en Acceso a Llaveros, la primera lectura puede pedirte permiso.
- **Historial sin secretos.** En las consolas de TermIA, una línea con pinta de token (`glpat-…`, `ghp_…`, `sk-ant-…`, `sk-proj-…`, `AKIA…`/`ASIA…`, `npm_…`, `hf_…`, `AIza…`, `Bearer <token>`, `PRIVATE-TOKEN: <token>`, o una asignación como `export ALGO_TOKEN=valor` o `ALGO_TOKEN+=valor`) se ejecuta igual, pero no se guarda en `~/.zsh_history`, y a la interfaz (título de la pestaña, «Explicar») le llega como `[línea oculta]`. Nombres como `MAX_TOKENS` o `tokenizer` no cuentan: la palabra `TOKEN`, `SECRET`, `PASSWORD` o `API_KEY` debe estar completa en el nombre. **Límite:** el filtro actúa sobre el historial de zsh. Herramientas como atuin o zsh-histdb guardan el historial por su cuenta y este filtro no las cubre.
- **Claude Code corre sin tus secretos.** Si abres `claude` en una consola con secretos, ese comando arranca sin ellos y la consola los recupera al volver al prompt. Para cambiar la lista de programas, define `termia_sin_secretos=(claude otro)` en tu `.zshrc`, o `termia_sin_secretos=()` para desactivarlo. Es una protección de buena fe: no ve un `claude` que lance un script o una función tuya. Y mientras un programa corre con el secreto en su entorno, otro proceso tuyo podría leerlo con `ps -E`, como pasa con cualquier variable de entorno. Tampoco impide que un programa lea el Llavero directo: el ítem confía en `/usr/bin/security`, así que cualquier programa tuyo, Claude Code incluido, puede pedirle a `security` un ítem `termia:<nombre>` sin que macOS pregunte.

## Integración de shell

Para saber en qué carpeta está cada consola y qué comando corre, TermIA arranca zsh con su propia carpeta de configuración (`resources/shell/zsh`). Esa carpeta carga tus archivos (`.zshenv`, `.zprofile`, `.zshrc`, `.zlogin`) sin modificarlos y agrega marcas estándar (OSC 133, OSC 7) al prompt. Tu historial sigue en `~/.zsh_history`. Las marcas llevan un código propio de cada consola (nonce) para que un programa no pueda imitarlas; ese código llega a la shell por un archivo de un solo uso que ella borra al arrancar, no por el entorno, así que `ps -E` no lo muestra.

Con otra shell, TermIA funciona igual, pero las pestañas usan el nombre del proceso en vez del proyecto.

## Configuración

⌘, (menú TermIA › Ajustes…) o el engranaje al pie de la barra de actividad abren la pestaña **Configuración**, o activan la que ya está. Cada ajuste se aplica al instante, también en las consolas abiertas, y se guarda en `ajustes.json` dentro de `~/Library/Application Support/TermIA/` (solo lo que cambiaste; «Restablecer» vuelve al valor de siempre).

- **Barra superior:** los límites de Claude con barra y número, solo el número u ocultos; la música, con Spotify y YouTube Music por separado. Apagadas, TermIA no consulta esas apps.
- **Al cerrar y abrir:** si cerrar la última pestaña cierra TermIA o abre una consola nueva en `~`, si TermIA se abre al iniciar sesión en la Mac (también se cambia en Ajustes del Sistema), y si se reabren las consolas y se retoma Claude.
- **Terminal:** tamaño de letra (10 a 24), interlineado (1,0 a 2,0), cursor que parpadea, sugerencias en línea y líneas que se guardan hacia arriba (1.000 a 100.000).
- **Avisos de Claude:** la notificación de macOS, su sonido y el número en el Dock, cada uno por separado. El aviso en la pestaña sigue siempre.
- **GitLab:** el aviso cuando termina un pipeline.
- **Otros:** los atajos en la barra del editor y el ícono en la barra de menú de macOS.

Un `ajustes.json` dañado no impide abrir TermIA: lo que no se entiende vuelve a su valor de siempre.

## config.json

Lo que depende de tus herramientas personales (servicios propios, reenvío de puertos, la aplicación OAuth de GitLab) se configura en `config.json`, dentro de `~/Library/Application Support/TermIA/`. Está fuera del repo. Si no existe o tiene errores, las vistas que lo usan explican cómo configurarlas y el resto de la app sigue igual. Se vuelve a leer cada vez que abres una vista que lo usa, así que no hace falta reiniciar.

```json
{
  "servicios": [
    {
      "nombre": "Monitor",
      "estado": ["/usr/bin/curl", "-s", "-o", "/dev/null", "--connect-timeout", "2", "http://127.0.0.1:9000/"],
      "encender": ["mi-monitor", "start"],
      "apagar": ["mi-monitor", "stop"],
      "detalle": ["mi-monitor", "status"]
    }
  ],
  "puertos": {
    "reenvio": {
      "listar": ["node", "/ruta/al/script.mjs", "list"],
      "abrir": ["node", "/ruta/al/script.mjs", "open", "{puerto}"],
      "cerrar": ["node", "/ruta/al/script.mjs", "close", "{puerto}"]
    }
  },
  "gitlab": { "secreto": "gitlab", "aplicacion": "<Application ID de tu aplicación OAuth>" }
}
```

- Cada comando es una lista: primero el ejecutable y después los argumentos. Nunca pasan por una shell. Si el ejecutable no trae ruta, se busca en el PATH de tu shell de login, porque una app abierta desde el Dock no tiene el de la terminal. Si no existe, el mensaje dice «No encontré "x" en el PATH».
- `estado` sale con 0 si el servicio está encendido. Los tiempos límite son 5 s para `estado`, 15 s para `detalle`, 60 s para `encender` y `apagar`, 30 s para `listar` del reenvío de puertos y 90 s para `abrir` y `cerrar`.
- `{puerto}` es el único reemplazo permitido, solo como argumento completo, y siempre vale un número de 1 a 65535.
- Se admiten hasta 10 servicios y no se aceptan caracteres de control. Un argumento puede ser un texto vacío (p. ej. `-T ''`), pero no el ejecutable.
- `gitlab.aplicacion` es el Application ID de tu aplicación OAuth de gitlab.com y `gitlab.secreto`, el nombre del ítem del Llavero del token personal de respaldo (por omisión, `gitlab`).
- Las pruebas nunca llaman a `claude`, GitLab, Docker ni al router reales: usan falsos.

## Privacidad y seguridad

- **Nada sale de tu Mac sin que lo pidas:**
  - **Explicar** manda la salida a Claude Code, con los secretos ocultos;
  - **GitLab** solo habla con gitlab.com;
  - la **música** consulta apps locales.
- **Tus tokens viven en el Llavero de macOS,** nunca en archivos. El de GitLab solo va a gitlab.com y nunca llega a la interfaz.
- **Las conversaciones de Claude Code** se leen solo en local, para los avisos, las sesiones y los repos de la vista GitLab. Nunca se guarda ni se manda su contenido.
- **La app instalable apaga los fuses de Electron** que permitirían a otro proceso usarla para correr su propio código (`RunAsNode`, `NODE_OPTIONS` y `--inspect`). Una terminal suele tener permisos de privacidad de macOS (Acceso total al disco, por ejemplo).
- **Lo que TermIA guarda** está en `~/Library/Application Support/TermIA/`: ajustes, consolas, favoritas, colores y seguimiento de GitLab.

## Desarrollo

Para compilar TermIA desde el código necesitas **Node.js 22.12** o más nuevo y las **herramientas de línea de comandos de Xcode** (`xcode-select --install`): `npm install` compila node-pty para Electron con clang y Python 3, y `npm run build` compila el adaptador de música. Para publicar, además, la CLI de GitHub ([`gh`](https://cli.github.com/)).

```sh
npm install               # las dependencias, con node-pty compilado para Electron
npm run dev               # la app con recarga en caliente
npm run typecheck
npm test                  # pruebas unitarias
npm run test:integration  # zsh y node-pty reales, dentro de Electron
npm run test:e2e          # la app compilada, con Playwright
npm run test:packaged     # la app empaquetada (después de npm run dist)
npm run instalar          # compila, corre las pruebas empaquetadas e instala en /Applications
```

Para publicar una versión, sube la versión en `package.json`, escribe `docs/releases/<versión>.md`, haz push de `main` y corre `npm run publicar`. Ese comando:
- compila y empaqueta el `.dmg` y el `.zip`;
- corre las pruebas empaquetadas;
- calcula las sumas SHA-256;
- y crea el release con `gh`.

Las capturas de este README se rehacen, con datos inventados, con `npm run build && npx playwright test -c playwright.capturas.config.ts`.

## Stack

Electron + TypeScript + React + [xterm.js](https://xtermjs.org/) + [node-pty](https://github.com/microsoft/node-pty), el mismo motor de terminal que usa VS Code. Se compila con electron-vite y se empaqueta con electron-builder.

## Licencia

[MIT](LICENSE). El software de terceros que va dentro de la app, con sus licencias, está en [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

TermIA es un proyecto independiente, sin relación con Anthropic, GitLab, Spotify ni Google. Claude, Claude Code, GitLab, Spotify y YouTube Music son marcas de sus dueños.
