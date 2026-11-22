# TermIA — Avisos de Claude Code: diseño

- **Fecha:** 2026-11-22
- **Estado:** aprobado por el usuario el 2026-11-22.
- **Base:** la rama `secretos` (prototipo 1 más secretos desde el Llavero).

## Intención

El usuario corre varias sesiones de Claude Code en distintas consolas y pierde de vista cuál terminó y cuál le está pidiendo permiso. Hoy tiene que revisar las pestañas una por una, y si está en otra app no se entera.

TermIA debe avisar **sin que el usuario tenga que mirar**:

- en la pestaña de esa consola;
- con una notificación de macOS y un sonido cuando esa consola no está a la vista;
- con un número en el ícono del Dock.

El usuario eligió este alcance: pestaña, notificación, Dock y sonido.

## Objetivos

1. **Estado de Claude en la pestaña:** trabajando, te necesita (permiso, pregunta o inicio de sesión), terminó o error.
2. **Notificación de macOS con sonido** cuando Claude pasa a "te necesita", "terminó" o "error" y esa consola no está a la vista. Un clic lleva a esa consola.
3. **Número en el Dock** con las consolas que esperan al usuario.
4. **Sin hooks y sin tocar `~/.claude`.**

## No objetivos

- Hooks de Claude Code, y reutilizar el servidor de otra herramienta que ya los use.
- Otros agentes, o programas que hablen el mismo protocolo con otro `app=`.
- Claude Code dentro de tmux o por ssh. Ahí no reporta su estado a la terminal.
- Elegir el sonido, silenciar por consola o pantalla de ajustes.
- Historial de avisos.

## Anti-objetivos

Fracasa, aunque funcione, si:

- Avisa de algo que el usuario ya está mirando. Un turno terminado en la consola que tiene enfrente no debe notificar ni sonar.
- Llena la pantalla de notificaciones: un programa que repite la secuencia, o muchos turnos cortos seguidos.
- Le quita el foco al usuario o trae la ventana al frente sin un clic suyo.
- Un texto que viene de la consola, y que cualquier programa puede imprimir, rompe la interfaz o se muestra con caracteres de control.

## Restricciones

- **El protocolo no está documentado.** Claude Code 2.1.295 o posterior lo habla (el usuario tiene la 2.1.330). La documentación pública solo dice que existe y que reporta si cada sesión está trabajando, esperando o terminada. El formato de abajo se leyó del ejecutable instalado de la 2.1.330. Por eso el lector va en una sola función con pruebas, y si Anthropic cambia el formato, solo hay que tocar esa función.
- **No se escribe en la configuración del usuario.** Ni `~/.claude/settings.json` ni `~/.claude.json`.
- **`CLAUDE_CODE_DISABLE_TERMINAL_TITLE=1` apaga el protocolo.** Es decisión del usuario; TermIA no la toca.
- **Repo público:** sin rutas personales ni datos del usuario.
- **Todo en español**, con ortografía completa.

## Enfoques considerados

- **A. El protocolo de estado de Claude Code, OSC 7501 (elegido).** Claude le pregunta a la terminal si lo soporta; si responde, le informa cada cambio de estado con su motivo y un detalle. No requiere hooks ni configuración, distingue "terminó" de "te necesita" y trae el título de la sesión. El costo: no está documentado y puede cambiar.
- **B. Hooks de Claude Code** (Stop, Notification, PermissionRequest), escribiendo a la terminal o a TermIA. Es el camino documentado, pero obliga a tocar `~/.claude/settings.json`, donde el usuario ya tiene otras herramientas enganchadas a todos los eventos. Además, el hook tendría que saber en qué consola corre. Descartado.
- **C. La campana (BEL)** con `preferredNotifChannel=terminal_bell`. No distingue "terminó" de "te necesita", cualquier programa la toca y obliga a lanzar `claude` con un ajuste. Descartado.

## Diseño

### El protocolo (OSC 7501, leído de la 2.1.330)

**La pregunta.** Al arrancar, Claude envía `ESC ] 7501 ; ? BEL` junto con otras preguntas a la terminal. Toma la terminal como compatible si recibe un OSC 7501 cuyo contenido empieza con `?`.

Del código se infiere que la pregunta termina con un pedido de identificación de la terminal (DA1) que sirve de cierre: si la respuesta a DA1 llega antes que la de 7501, Claude da la terminal por incompatible. Por eso **la respuesta de TermIA tiene que llegar a la consola antes que la respuesta a DA1**.

**Los estados.** En cada cambio, Claude envía:

```
ESC ] 7501 ; state=<estado>:app=claude-code[:id=<id>][:kind=<tipo>][:progress=<0-100>][:title=<base64>][:msg=<base64>] BEL
```

Los campos van separados por `:` y llevan el formato `clave=valor`. `title` y `msg` vienen en base64 de UTF-8; Claude los corta a 192 y 2048 bytes. Al salir, envía `state=clear`, con o sin `:id=…`.

| `state` | Qué significa | Con qué campos |
|---|---|---|
| `working` | está trabajando | `progress`, y `msg` con un detalle |
| `blocked` | te necesita | `kind`: `permission` (permiso o pedido del sandbox), `question` (te hace una pregunta) o `auth` (inicio de sesión); `msg` con el detalle |
| `done` | terminó el turno | `msg` con un resumen |
| `idle` | en espera, sin nada pendiente | — |
| `error` | el turno terminó con error | `msg` con el error |
| `clear` | la sesión terminó | — |

### Responder la pregunta

En la integración de la consola, un handler de OSC 7501 contesta `ESC ] 7501 ; ? BEL` cuando el contenido es exactamente `?`.

- La respuesta sale por el mismo camino que las respuestas propias de xterm.js: `term.input(respuesta, false)`, dentro del handler, para que viaje por `onData` en orden y llegue antes que la respuesta a DA1.
- Esa respuesta no cuenta como texto escrito por el usuario: no despacha `userInput`.
- Cualquier programa puede hacer la pregunta. La respuesta es fija y no revela nada.

### Leer los estados

`parseProgramStatus(data: string)` en `src/renderer/src/terminal/claudeStatus.ts` recibe lo que va después de `7501;`.

- Devuelve el estado o `null`. Rechaza el `app` distinto de `claude-code`, un `state` o un `kind` desconocidos, y un base64 inválido.
- Decodifica `title` y `msg`, cambia los saltos de línea por un espacio, les quita los caracteres de control y los de formato y dirección del texto (U+200B a U+200F, U+202A a U+202E, U+2066 a U+2069, U+FEFF), los recorta en los bordes (un título en blanco cuenta como sin título) y los corta: el título a 120 caracteres y el detalle a 300.
- Ningún texto de la marca se interpreta como HTML. Va como texto en React y en la notificación.

### El estado en la consola

Un campo nuevo en `ConsoleState`, `claude`:

```
claude: {
  state: 'working' | 'blocked' | 'done' | 'idle' | 'error'
  kind?: 'permission' | 'question' | 'auth'
  title?: string     // el título de la sesión
  msg?: string
  id?: string        // la sesión que informó el estado
  seen: boolean      // para done y error: si el usuario ya lo vio
} | null
```

- **El `id`:** un estado con otro `id` reemplaza al anterior, porque es la sesión que ahora habla. Un `clear` con un `id` distinto del guardado se ignora: no debe borrar el estado de una sesión que sigue viva.
- **`idle` no borra un `done` o un `error` sin ver.** Según el código de la 2.1.330, Claude manda `idle` solo cuando el turno se interrumpió, no después de terminar uno normal. Igual no se depende de eso: solo `working`, `blocked` y `clear`, o verlo, apagan un `done` o un `error` sin ver.
- `clear` lo deja en `null`. También queda en `null` cuando la shell vuelve al prompt (`promptStart`), porque eso significa que `claude` terminó, y cuando la consola termina.
- **"A la vista"** quiere decir que la pestaña está activa, la ventana tiene el foco y no está minimizada.
- Un `done` o un `error` que llega con la consola a la vista nace visto. Si no, queda sin ver hasta que la consola pasa a estar a la vista.
- `blocked` no tiene "visto": la marca dura mientras Claude siga esperando, porque sigue necesitando al usuario.

### En la pestaña

| Estado | Indicador | Tooltip |
|---|---|---|
| `working` | punto gris tenue, con una animación suave | `Claude está trabajando` y el detalle |
| `blocked` | punto ámbar | `Claude te necesita: <permiso / pregunta / inicio de sesión>` y el detalle |
| `done` sin ver | punto verde | `Claude terminó` y el resumen |
| `error` sin ver | punto rojo | `Claude tuvo un error` y el detalle |
| `idle`, o `done`/`error` vistos | nada | — |

Cuando Claude informa el título de la sesión, la pestaña lo usa como actividad en vez de `claude`: `termia · Secretos desde el Llavero`. El nombre que el usuario puso a mano sigue mandando.

### Notificación, sonido y Dock

- **Cuándo:** al **pasar** a `blocked`, `done` o `error`, y solo si la consola no está a la vista. Un `blocked` que sigue `blocked` con otro detalle no vuelve a notificar.
- **Texto:**
  - Título: `Claude te necesita · <proyecto>`, `Claude terminó · <proyecto>` o `Claude tuvo un error · <proyecto>`. Si la consola no tiene proyecto, va su carpeta.
  - Cuerpo: el tipo (`Pide permiso`, `Te hace una pregunta`, `Necesita que inicies sesión`) y el detalle. Para `done`, el título de la sesión o el resumen.
- **Sonido:** el de la notificación, con un sonido del sistema fijo. Si macOS está en No molestar, decide macOS.
- **Clic:** muestra y enfoca la ventana y activa esa consola. Sin clic, TermIA nunca se trae al frente sola.
- **Límite:** como máximo una notificación por consola cada 5 s y 6 por minuto en total. Las que se pasan del límite se descartan, pero el indicador de la pestaña y el Dock se actualizan igual.
- **Dock:** el número es la cantidad de consolas en `blocked`, `done` sin ver o `error` sin ver. Sin ninguna, el Dock queda sin número.
- **Dónde va cada cosa:** la interfaz decide, porque sabe qué consola está a la vista, y le pide al proceso principal que muestre la notificación y actualice el Dock por IPC. El proceso principal valida cada pedido (id de consola, textos con largo máximo), aplica el límite y crea la notificación.

### Seguridad

- Cualquier programa de la consola puede imprimir OSC 7501, y no lleva nonce porque lo emite Claude, no la integración de TermIA. Lo peor que puede hacer un programa con eso es mostrar una notificación falsa con su texto. Por eso el texto se limpia y se corta, el límite de notificaciones lo aplica el proceso principal y un clic solo enfoca una consola.
- La respuesta a la pregunta es fija.
- Las notificaciones no llevan acciones ni enlaces.

### Pruebas

- **Unitarias:**
  - `parseProgramStatus`: cada estado y cada tipo, base64 válido e inválido, `app` ajeno, caracteres de control y textos largos.
  - El reducer: transiciones, "visto", `clear`, `promptStart` y consola terminada.
  - La decisión de notificar: a la vista o no, transición o repetición, y el límite de tiempo.
  - La cuenta del Dock.
  - Los validadores del IPC.
- **De punta a punta (Playwright):**
  - En una consola, `printf '\e]7501;?\a\e[c'` seguido de leer la respuesta: llega `\e]7501;?` antes que la respuesta a DA1.
  - Con `printf` de estados: los puntos de la pestaña y sus tooltips; el número del Dock (`app.getBadgeCount()`); y que la notificación se pide solo si la consola no está a la vista. En la prueba, `Notification.prototype.show` se reemplaza desde `app.evaluate` para registrar en vez de mostrar.
  - Al activar la pestaña, el verde se apaga y el número baja.
- **Manual, a cargo del usuario:** con el Claude Code real, comprobar la notificación, el sonido y el clic. Las pruebas nunca ejecutan el `claude` real.

## Decide quien construye

- El dibujo de los puntos y su animación, siguiendo los colores actuales: ámbar `#F2B366`, verde y rojo de las marcas de comando.
- Qué sonido del sistema usar, después de comprobar en la documentación de Electron cómo se nombra.
- Cómo marcar la respuesta a la pregunta para que no cuente como texto escrito.
- Cómo la interfaz sabe si la ventana tiene el foco y si está minimizada.

## Decisiones de Claude que el usuario puede corregir

1. La pestaña muestra el título de la sesión de Claude como actividad.
2. "Trabajando" también se muestra, con un punto gris tenue, para saber cuáles están ocupadas.
3. `error` avisa igual que `done`, en rojo.
4. Notifica solo si la consola no está a la vista, aunque TermIA esté al frente en otra pestaña.
5. Una notificación cada 5 s por consola como máximo, y 6 por minuto en total.
6. Solo se aceptan estados con `app=claude-code`.
7. Se guarda el `id` de la sesión: un `clear` de otra sesión no borra el estado.
8. `idle` no apaga un `done` o un `error` sin ver.
