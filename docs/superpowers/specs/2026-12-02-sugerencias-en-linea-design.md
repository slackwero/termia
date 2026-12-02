# Sugerencias en línea

Diseño del 2026-12-02. Las decisiones del usuario se marcan como tales. El resto son propuestas de Claude, que el usuario aprueba al aprobar este documento.

## Para qué

El usuario quiere en TermIA las sugerencias que conoce de Warp. Mientras escribe, aparece en texto tenue lo más probable para completar la línea, y Tab lo acepta. Las sugerencias aprenden de dos cosas:
- del historial: escribe `ls` y le propone `ls -la`;
- de lo que acaba de hacer: después de `mkdir carpeta1`, el prompt vacío le ofrece `cd carpeta1`.

Hoy TermIA no sugiere nada. Tab completa como siempre en zsh (`expand-or-complete`).

## Qué se ve

- **Texto tenue después del cursor,** en el gris de `brightBlack` del tema (`#5B636E`). Lo que el usuario escribió no cambia de color.

```
~/proyectos/demo ❯ git com█mit -m "arreglo del login"
                          └───────── tenue ─────────┘
```

- **Con el prompt vacío, justo después de un comando,** aparece lo que suele venir después:

```
~/proyectos ❯ mkdir carpeta1
~/proyectos ❯ █cd carpeta1
               └── tenue ──┘
```

- **Aceptar:**
  - **Tab** acepta la sugerencia completa cuando hay una a la vista (decisión del usuario). Si no hay ninguna, Tab completa como siempre.
  - **→ y Fin** también la aceptan si el cursor está al final de la línea. Con el cursor en otro lugar, se mueven como siempre (propuesta de Claude: es como en Warp).
  - Aceptar solo pone el texto en la línea. **Nunca la ejecuta.** El usuario la corre con Enter.
- **Enter corre solo lo escrito.** El texto tenue desaparece de la pantalla antes de correr el comando: no queda en la salida ni en el historial.
- **No hay sugerencia:**
  - con el cursor en medio de la línea;
  - mientras se recorre el historial con ↑ y ↓;
  - en una consola recién abierta con el prompt vacío, porque todavía no hay «lo recién hecho»;
  - cuando zsh pide otra cosa que no es el prompt principal (`vared`, `read`, el diálogo de `termia-secreto`).

## De dónde sale cada sugerencia

**Decisión del usuario:** aprender del historial qué suele venir después de cada comando, incluso reusando el argumento, con reglas fijas de respaldo. Se descartaron solo reglas fijas, porque cubren poco, y preguntarle a Claude, porque tarda segundos y gasta el cupo en cada prompt.

### Lo que se aprende

El motor recorre el historial en orden y mira cada par de comandos seguidos (A y luego B):
- **Par literal:** «después de exactamente A vino B». Así salen `git add .` → `git commit -m …` y `npm install` → `npm run dev`.
- **Par con argumento:** si B usa como palabra el último argumento de A, se guarda una plantilla para el comando de A. Por ejemplo, `mkdir carpeta1` → `cd carpeta1` deja la plantilla «después de `mkdir <x>`, `cd <x>`». Con esa plantilla, después de `mkdir nueva` se propone `cd nueva`.
  - No cuentan los argumentos que no dicen nada (`.`, `..`, `-`, `~` y las opciones que empiezan con `-`).
- **Cada par cuenta cuántas veces apareció y cuándo fue la última.** Gana el más frecuente y, si empatan, el más reciente.
- **Un par aprendido se usa solo si apareció al menos 2 veces** (decisión de Claude). Con una sola vez, puede ser casualidad o el cruce de dos consolas. Para lo que se hizo una sola vez están las reglas fijas.

### Las reglas fijas de respaldo

Valen cuando el historial no tiene un par aprendido para el comando recién hecho:

| Después de | Se sugiere |
|---|---|
| `mkdir <x>` o `mkdir -p <x>` | `cd <x>` |
| `git clone <url>` | `cd <nombre del repo>`, el de la URL sin `.git` |
| `git clone <url> <carpeta>` | `cd <carpeta>` |
| `python3 -m venv <x>` o `python -m venv <x>` | `source <x>/bin/activate` |
| `git switch -c <rama>` o `git checkout -b <rama>` | `git push -u origin <rama>` |

### Qué se sugiere en cada momento

- **Con el prompt vacío,** después de que un comando terminó en esa consola:
  1. el par literal del comando recién hecho;
  2. si no hay, su plantilla con el argumento nuevo;
  3. si no hay, la regla fija;
  4. si no hay, nada.
  - Después de un comando que no existe (código 127), nada.
- **Mientras se escribe,** con el cursor al final:
  1. la sugerencia del prompt vacío, si empieza con lo escrito;
  2. si no, la línea más reciente del historial que empieza con lo escrito y es más larga.
- **«Lo recién hecho»** es el comando que corrió en esa consola, tal como se escribió (el que zsh recibe en `preexec`), y no el último del historial: si ese comando tenía un secreto, nunca entró al historial.

### Nunca un secreto

- **No se sugiere ni se aprende ninguna línea que `__termia_parece_secreto` marque como secreto.** Es el mismo detector que hoy impide que esas líneas entren al historial. Sirve también para las líneas viejas con tokens que siguen en `~/.zsh_history`.
- **Si el comando recién hecho parece un secreto,** no se sugiere nada después de él.
- **La sugerencia final se vuelve a revisar con el detector** antes de mostrarla, también la que sale de una plantilla con el argumento nuevo.
- **Tampoco se sugieren líneas de varias líneas** (con saltos de línea): no caben como texto tenue y pueden traer cualquier cosa.

## El historial entre consolas

- **Hoy cada zsh escribe su historial en `~/.zsh_history` recién al cerrarse.** macOS no activa ni `INC_APPEND_HISTORY` ni `SHARE_HISTORY`.
- **Para que lo hecho en una consola sirva en las demás,** las consolas de TermIA activan `INC_APPEND_HISTORY`: cada comando se escribe en el archivo apenas se ejecuta, con el mismo filtro de secretos de siempre. Lo propuso Claude con el enfoque, y el usuario lo aprobó.
- **El motor lee las líneas nuevas del archivo antes de cada prompt,** solo si cambió, y aprende de ellas.
- **La flecha ↑ de cada consola no cambia:** sigue recorriendo el historial de esa consola, como hoy. No se activa `SHARE_HISTORY`.
- **Un efecto lateral bueno:** si TermIA se cierra de golpe, los comandos de sus consolas ya quedaron en el historial.

## Configuración

- **Un interruptor nuevo, «Sugerencias en línea»,** en la sección «Terminal», encendido por omisión. Ya estaba reservado en el diseño de Configuración.
  - Ayuda: «El resto probable del comando, en texto tenue. Tab o → lo aceptan.»
- **Se aplica al instante, como el resto de Configuración:** desde el siguiente prompt de cada consola, también las ya abiertas.
  - Apagado, no aparece texto tenue y Tab vuelve a completar como siempre.
  - La escritura inmediata del historial (`INC_APPEND_HISTORY`) sigue, porque no depende del interruptor.

## Convivencia con la configuración del usuario

- **TermIA no toca el `.zshrc` del usuario.** Todo vive en la integración que TermIA carga después de él (`resources/shell/zsh/`).
- **Si el usuario ya carga zsh-autosuggestions u otro plugin de sugerencias,** las de TermIA no se activan, para no dibujar dos textos tenues (decisión de Claude). Hoy el usuario no tiene ninguno.
- **Tab, → y Fin se envuelven en vez de reemplazarse:** sin sugerencia, hacen exactamente lo que hacían antes de cargar la integración, aunque el usuario los haya cambiado en su `.zshrc`.
- **Los ganchos de zle se suman con `add-zle-hook-widget`,** sin pisar los del usuario.

## Restricciones

- zsh 5.9 de macOS, el que usan las consolas.
- **Escribir no puede sentirse más lento.** El cálculo por tecla tiene que ser inmediato. Lo pesado (aprender del historial) se hace al abrir la consola y antes de cada prompt, nunca por tecla.
- **Abrir una consola tampoco puede demorarse de forma notoria.** Con unas 2000 líneas de historial, el aprendizaje inicial debe tardar menos de 100 ms (decisión de Claude). Al restaurar 30 consolas a la vez, cada shell aprende en paralelo.
- `~/.zsh_history` guarda los caracteres no ASCII en el formato interno de zsh («metafied»). Hay que leerlo con las herramientas de zsh (`fc -R`, `fc -p`/`fc -P`), no como texto plano, o las eñes y tildes saldrían rotas.
- Todo el texto visible va en español, con ortografía completa.
- Las pruebas nunca leen el `~/.zsh_history` real: usan la carpeta personal temporal, como hoy.
- Lo publicado no lleva datos personales.

## Enfoques

**De dónde sale «lo siguiente» (decisión del usuario: la 2 con las reglas de la 1 como respaldo):**
1. Reglas fijas: predecibles, pero solo cubren lo anotado a mano.
2. Aprender del historial qué viene después de cada comando, reusando el argumento (elegido).
3. Preguntarle a Claude después de cada comando: tarda segundos y gasta el cupo en cada prompt.

**Cómo se construye (decisión del usuario: la 1):**
1. **Todo dentro de zsh, con un widget propio (elegido).** El texto tenue se dibuja con `POSTDISPLAY` y `region_highlight`, y el motor vive en la misma integración. No hay latencia ni piezas que se comuniquen entre sí.
2. **zsh-autosuggestions (MIT) con estrategias propias.** Lo de mientras se escribe está muy probado, pero ese plugin nunca sugiere con el prompt vacío, que es el caso principal (`mkdir` → `cd`).
3. **Motor en TermIA y texto tenue dibujado por la terminal,** como VS Code. Tiene datos limpios por consola y por carpeta, pero dibujar sobre xterm en la posición del cursor, sincronizado con lo que edita zsh, es frágil y mucho más trabajo.

## Pruebas

- **Del motor, en zsh real** (pruebas de integración, que corren zsh con la integración y una carpeta personal temporal):
  - el par literal, el par con argumento y el umbral de 2 apariciones;
  - las reglas fijas, una por fila de la tabla;
  - el orden de prioridad con el prompt vacío y mientras se escribe;
  - ninguna línea con pinta de secreto se sugiere ni se aprende, tampoco una que viene de una plantilla;
  - nada después de un comando con código 127, ni después de uno que parece un secreto;
  - las líneas de varias líneas se ignoran;
  - un historial con eñes y tildes se lee bien;
  - el aprendizaje de 2000 líneas tarda menos de 100 ms.
- **Del dibujo y las teclas, con un PTY real:**
  - escribir `mkdir x` + Enter deja `cd x` en tenue en el prompt siguiente;
  - Tab lo pone en la línea y Enter lo corre;
  - Tab sin sugerencia completa un nombre de archivo, como siempre;
  - → con el cursor en medio de la línea solo mueve el cursor;
  - después de Enter, el texto tenue no queda en la pantalla;
  - una línea escrita en una consola aparece como sugerencia en otra, desde su siguiente prompt;
  - con el interruptor apagado no hay texto tenue, y Tab completa.
- **De punta a punta, en TermIA:** una consola, `mkdir`, el texto tenue y Tab. También el interruptor de Configuración, con efecto en una consola ya abierta.

## Fuera de alcance

- Preferir los comandos de la carpeta actual. Queda para después, si el usuario lo extraña.
- Sugerencias con inteligencia artificial.
- Aceptar una sola palabra de la sugerencia.
- Un menú de opciones, como el de completado de Warp.
- Sugerencias dentro de Claude Code, en ssh o en una zsh abierta desde la consola, que usan su propia configuración.
- Cambiar cómo recorre el historial la flecha ↑.

## Lo que queda para quien construye

- Los nombres de funciones y variables, siguiendo el prefijo `__termia_` de la integración, y el archivo donde vive el código, dentro de `resources/shell/zsh/`.
- Cómo llega el interruptor a las consolas abiertas. Por ejemplo, un archivo de marca en la carpeta de datos de TermIA, cuya ruta la consola recibe al abrirse y que zsh revisa en cada prompt.
- Cómo se detecta un plugin de sugerencias ya cargado.
- La estructura de datos del motor dentro de zsh (arreglos asociativos o lo que rinda mejor).
