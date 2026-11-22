# TermIA — Secretos desde el Llavero: diseño

- **Fecha:** 2026-11-21
- **Estado:** aprobado por el usuario el 2026-11-21.
- **Base:** el prototipo 1 (`docs/superpowers/specs/2026-11-20-prototipo-1-design.md`), en especial su integración de zsh y sus marcas con nonce.

## Intención

Probar en la consola un script que habla con un servicio, por ejemplo uno que se conecta a GitLab y lee `GITLAB_TOKEN`, hoy se resuelve con `export GITLAB_TOKEN=<token>`. Esa línea queda en `~/.zsh_history` para siempre, con el token en texto plano.

TermIA debe dar otra salida: el token vive en el Llavero de macOS y se carga **en la sesión de una consola**, con un comando que no contiene el valor. Desde ese momento, todos los programas de esa consola lo ven. Al cerrar la consola, o al descargarlo, desaparece. Las demás consolas no lo tienen.

## Objetivos

1. **Guardar** un secreto en el Llavero sin que el valor pase por la línea de comandos, el historial ni la pantalla.
2. **Cargarlo** en la consola actual, ya abierta, como variable de entorno exportada, y **descargarlo** cuando ya no haga falta.
3. **Ver en la pestaña** qué consolas tienen secretos cargados y cuáles son (por nombre, nunca el valor), con un botón para descargarlos.
4. **Que el historial no guarde secretos:** las líneas con pinta de token no se escriben en el archivo de historial.
5. **Que Claude Code no los reciba:** si se abre `claude` en una consola con secretos, ese comando corre sin ellos y la consola los recupera al volver al prompt.

## No objetivos (iteraciones siguientes)

- Una vista "Secretos" en la barra lateral para listar, agregar o cargar con clics.
- Abrir una consola nueva que ya nazca con secretos.
- Shells distintas de zsh y terminales distintas de TermIA. El comando existe solo dentro de las consolas de TermIA.
- Filtrar el historial de otras terminales: eso se haría en el `.zshrc` del usuario, fuera de TermIA.
- Rotar o vencer secretos, o sincronizarlos con otro gestor.

## Anti-objetivos

Fracasa, aunque funcione, si:

- El valor de un secreto aparece en el historial, en la pantalla, en los argumentos de un proceso, en un archivo, en un registro de TermIA o en el código JavaScript de TermIA (interfaz o proceso principal).
- macOS pide permiso para leer el Llavero cada vez que se recompila TermIA.
- Cargar un secreto en una consola lo deja visible en otra.
- Las pruebas tocan el llavero de sesión del usuario o ejecutan el `claude` real.

## Restricciones

- **Se lee y escribe con `/usr/bin/security`, por ruta absoluta.** Una API nativa desde Electron haría que macOS volviera a pedir permiso tras cada compilación, porque la firma ad-hoc cambia la identidad de la app. `security` es un binario de Apple con identidad estable. La ruta absoluta impide que un `security` puesto antes en el `PATH` de un proyecto reciba los valores.
- **El valor nunca va como argumento.** Para guardar, se usa `security add-generic-password … -w` con `-w` al final, y `security` lo pide por teclado sin eco (el manual lo recomienda así). Para cargar, el valor llega por la salida de error de `security` (opción `-g`) a la función de shell y no se imprime. No se usa `-w` porque devuelve en hexadecimal los valores con eñes, tabulaciones o saltos de línea, y entonces no se distinguen de un token que ya es hexadecimal (verificado en macOS 26).
- **Nunca `-A`** (acceso para cualquier app sin preguntar). El ítem queda con el acceso por defecto, que confía en la app que lo creó: `security`.
- **zsh 5.9 en macOS 26**, con la integración del prototipo 1: los hooks se cargan después del `.zshrc` del usuario, el `precmd` de TermIA va primero y el `preexec` va al final.
- **Repo público:** ni el código ni las pruebas pueden traer tokens reales, nombres de organizaciones ni rutas personales. Los ejemplos usan `gitlab` y `GITLAB_TOKEN`.
- **Todo en español**, con ortografía completa, incluidos los mensajes del comando.

## Enfoques considerados

- **A. Una función de shell que lee el Llavero (elegido por el usuario).** La integración de zsh trae `termia-secreto`. Lo escribe el usuario, o lo manda un botón de TermIA, y la función exporta la variable en esa misma shell. Sirve en una consola ya abierta, el valor nunca pasa por TermIA y no depende de la firma de la app. El costo: solo funciona en zsh, y la primera lectura de un ítem que no creó `security` hace que macOS pida permiso.
- **B. Una consola nueva que nace con el secreto.** TermIA lee el Llavero y abre la consola con la variable en su entorno. Funciona con cualquier shell, pero no sirve en la consola donde uno ya está trabajando, que es el caso real. Además, el valor pasaría por el proceso principal de TermIA. Queda como posible iteración.
- **C. Que TermIA escriba `export VAR=<valor>` en la consola.** Descartado: el valor se vería en pantalla y quedaría en el historial, justo lo que se quiere evitar.
- **D. Leer el Llavero desde Electron con una API nativa.** Descartado por la restricción de la firma ad-hoc: macOS pediría permiso después de cada compilación.

## Diseño

### Dónde vive cada secreto

Un secreto es un **ítem de contraseña genérica** del llavero de sesión:

| Atributo | Valor |
|---|---|
| Servicio (`-s`) | `termia:<nombre>`, por ejemplo `termia:gitlab` |
| Cuenta (`-a`) | la variable que se exporta, por ejemplo `GITLAB_TOKEN` |
| Etiqueta (`-l`) | `TermIA: <nombre>`, para reconocerlo en Acceso a Llaveros |

El **nombre** identifica al secreto y es lo que se escribe. Puede haber varios secretos para la misma variable (por ejemplo, `gitlab-personal` y `gitlab-trabajo`, ambos como `GITLAB_TOKEN`); se carga uno a la vez.

**Reglas de nombres**, validadas antes de llamar a `security`:

- **Nombre:** `^[a-z0-9][a-z0-9._-]{0,63}$`. No puede empezar con `-`, así que no se confunde con una opción.
- **Variable:** `^[A-Z_][A-Z0-9_]{0,63}$`. Se rechazan las que cambian cómo funciona la shell o cómo cargan código los programas. La lista es un **mínimo**; quien construye agrega las de la misma clase que encuentre:
  - `PATH`, `HOME`, `SHELL`, `USER`, `LOGNAME`, `TMPDIR`, `PWD`, `OLDPWD`, `IFS`, `TERM`, `LANG`, `ZDOTDIR`, `HISTFILE`, `FPATH`, `PS1` a `PS4`, `PROMPT*` y `LC_*`.
  - `DYLD_*`, `LD_*`, `BASH_ENV`, `ENV`, `NODE_OPTIONS`, `NODE_PATH`, `PYTHONPATH`, `PYTHONSTARTUP`, `PERL5LIB`, `PERL5OPT`, `RUBYOPT`, `RUBYLIB`, `GIT_SSH_COMMAND`, `GIT_EXEC_PATH` y `GIT_CONFIG_*`.
  - `TERMIA_*`, `ELECTRON_*` y `CLAUDE*`.

  La misma validación vale al cargar, porque un ítem pudo crearse a mano con una cuenta cualquiera.

### El comando `termia-secreto`

Es una función de la integración de zsh. Usa `emulate -L zsh` y `setopt no_xtrace`, así que no la afectan las opciones del usuario. `emulate -L zsh` solo no basta: no apaga `xtrace`, y la traza mostraría el valor. Nunca imprime un valor. Los errores van a la salida de error y la función devuelve un código distinto de 0.

| Uso | Qué hace |
|---|---|
| `termia-secreto guardar <nombre> <VARIABLE>` | Crea el ítem con `security add-generic-password -a <VARIABLE> -s termia:<nombre> -l "TermIA: <nombre>" -U -w`. `security` pide el valor dos veces, sin eco. Si ya existe ese nombre con la misma variable, avisa y lo reemplaza. Si existe con otra variable, se niega y sugiere `borrar`. No carga el secreto. Rechaza un tercer argumento con un mensaje claro: el valor no va en la línea de comandos. |
| `termia-secreto cargar <nombre>…` | Para cada nombre: lee la cuenta del ítem (`find-generic-password -s termia:<nombre>`, sin `-w`), valida la variable, lee el valor con `-g` y lo exporta. `-g` entrega `password: "<valor>"` si el valor es texto simple, o `password: 0x<HEX>  "…"` si tiene cualquier otro carácter; en ese caso se decodifica el hexadecimal, byte por byte, y el valor queda exacto. Un valor con un byte nulo se rechaza, porque no cabe en una variable de entorno. Responde `Cargué GITLAB_TOKEN (gitlab) en esta consola.` Si la variable ya tenía un valor que no puso TermIA, lo reemplaza y avisa: `GITLAB_TOKEN ya tenía un valor; lo reemplacé. Al descargar quedará sin valor.` Si el ítem no existe, el Llavero está bloqueado o el usuario niega el permiso, no exporta nada y explica qué pasó. Un valor vacío se rechaza. |
| `termia-secreto descargar [<nombre>…]` | Sin argumentos, descarga todos los de esta consola. Hace `unset` de la variable y la deja de seguir. No devuelve el valor que la variable tenía antes de cargar: quitar el secreto deja la variable vacía, y lo más probable es que ese valor anterior fuera justamente un token escrito a mano. |
| `termia-secreto lista` | Lista los secretos de TermIA del Llavero como `nombre → VARIABLE`, y marca cuáles están cargados en esta consola. Los obtiene de `security dump-keychain`, que lista atributos sin descifrar valores y no pide permiso. |
| `termia-secreto borrar <nombre>` | Pide confirmación (`¿Borrar «gitlab» del Llavero? [s/N]`) leyendo una tecla de la terminal con `read -k 1` (no `read -q`, que solo acepta "y" como sí), borra el ítem con `delete-generic-password` y, si estaba cargado, lo descarga. Cualquier respuesta distinta de `s` cancela. |
| `termia-secreto` (sin argumentos o con `ayuda`) | Muestra estos usos. |

### Lo que la consola recuerda

La función lleva la cuenta en dos arreglos asociativos **no exportados**, que ningún proceso hijo hereda: qué variable vino de qué nombre, y el valor cargado. El valor ya está en la memoria de la shell por estar exportado, así que la copia no expone nada nuevo; sirve para devolverlo después de ocultárselo a Claude Code y para notar cambios hechos a mano.

En cada `precmd`, después de reponer lo que se le haya ocultado a Claude Code, la integración revisa cada variable que sigue: si el usuario la borró o le puso otro valor, deja de seguirla, sin decir nada.

### Historial sin secretos

La integración agrega un hook a `zshaddhistory_functions`. Si la línea parece traer un secreto, el hook **devuelve 1** e imprime en la salida de error: `TermIA: esta línea no se guardó en el historial porque parece tener un secreto. Para la próxima: termia-secreto guardar.` La línea se ejecuta igual; solo deja de guardarse.

Debe devolver 1 y no 2. Lo probé en zsh 5.9: con 2 la línea no llega al archivo si están activos `inc_append_history` o `share_history`, pero sí llega cuando zsh escribe el historial completo (`fc -W`, que es lo que hace al salir sin esas opciones). Con 1 no llega en ningún caso. El costo: con ↑ ya no se puede recuperar esa línea después de ejecutar la siguiente.

Una línea parece traer un secreto, como mínimo, si contiene:

- Un prefijo de token conocido: `glpat-`, `gldt-`, `glrt-`, `glptt-`, `glft-`, `glcbt-`, `gloas-`, `ghp_`, `gho_`, `ghu_`, `ghs_`, `ghr_`, `github_pat_`, `sk-ant-`, `xoxb-`, `xoxp-`, o `AKIA` seguido de 16 mayúsculas o dígitos.
- Una asignación `NOMBRE=valor` cuyo nombre contenga, sin importar mayúsculas, `TOKEN`, `SECRET`, `PASSWORD`, `PASSWD`, `APIKEY` o `API_KEY`, y cuyo valor sea literal: no vacío y sin empezar con `$`, ni siquiera tras una comilla. Así `export GITLAB_TOKEN=abc` no se guarda, pero `export GITLAB_TOKEN=$(…)` sí.

Las líneas `termia-secreto …` se guardan normal: no llevan ningún valor.

### Claude Code corre sin secretos

Si Claude Code se abre en una consola con secretos, cualquier comando que ejecute los podría leer y mostrarlos en el chat. Por eso, en el `preexec` de TermIA (el último de la lista):

1. Si hay secretos cargados y el comando lanza un programa de la lista `termia_sin_secretos`, hace `unset` de esas variables antes de que el comando arranque. El programa hereda el entorno sin ellas.
2. Imprime una línea: `TermIA: claude corre sin tus secretos (GITLAB_TOKEN).`
3. En el próximo `precmd`, que es el primero de la lista, las vuelve a exportar desde la copia no exportada, antes de que corran los hooks del usuario.

**La lista:** si el usuario ya definió `termia_sin_secretos` en su `.zshrc`, se respeta. Si no, vale `(claude)`. Con `termia_sin_secretos=()` se desactiva.

**Cómo se detecta:** sobre el tercer argumento de `preexec`, el texto completo del comando. Lo probé en zsh 5.9: ahí los alias ya vienen expandidos (con `alias cc='claude -p'`, `cc hola` llega como `claude -p hola`). Se separa en palabras con `${(z)…}` y se revisa cada palabra en posición de comando: la primera y las que siguen a `|`, `|&`, `||`, `&&`, `;`, `&`, un salto de línea, `(` o `{`. Antes de decidir se saltan las asignaciones `VAR=valor` y las palabras que solo anteponen algo: `command`, `builtin`, `exec`, `noglob`, `nocorrect`, `nohup`, `time` y `env` con sus opciones y asignaciones. Se compara el último tramo de la ruta (`/opt/x/bin/claude` cuenta como `claude`).

**Límites conocidos:** es una protección de buena fe, no una barrera. No ve a Claude Code si lo lanza un script o una función del usuario, ni a otros agentes que no estén en la lista. Mientras un programa con el secreto en su entorno está corriendo, otro proceso del mismo usuario puede leer ese entorno con `ps -E`. Esto último vale para cualquier variable de entorno.

**El Llavero no pide permiso a `security`** (hallazgo de la revisión final, 2026-11-21). El ítem queda con el acceso por defecto, que confía en `/usr/bin/security`, la app que lo creó. Por eso cualquier programa del usuario, incluido Claude Code desde su herramienta de comandos, puede leer un ítem `termia:<nombre>` con `security find-generic-password`, en cualquier consola y sin diálogo. La protección evita que Claude Code herede los secretos por el entorno, no que los lea del Llavero. Crear el ítem con `-T ''` haría que cada lectura pidiera confirmación, a costa de un diálogo por cada `cargar`; queda a decisión del usuario.

### Marca nueva: secretos cargados

En cada `precmd`, justo antes de `133;A`, la integración emite:

```
OSC 633;S;<VARIABLE>=<nombre>,<VARIABLE>=<nombre>…;<nonce>
```

Con la lista vacía es `OSC 633;S;;<nonce>`. Solo lleva nombres, nunca valores. Como las demás marcas, la interfaz la ignora si no trae el nonce de la consola. También ignora la lista completa si alguna entrada no cumple las reglas de nombres, o si tiene más de 32 entradas; por eso `cargar` se niega a pasar de 32 secretos en una consola.

### Interfaz

- **Estado de la consola:** un campo nuevo, `secrets: { variable: string; name: string }[]`, que se reemplaza con cada marca `633;S`. Cuando la consola termina, queda vacío. Las marcas que lleguen después se ignoran, como las demás.
- **Llave en la pestaña:** si la lista no está vacía, la pestaña muestra un ícono de llave junto al botón de cerrar.
  - Al pasar el mouse dice `Secretos cargados: GITLAB_TOKEN (gitlab)`.
  - Tiene `aria-label`, y entra en el ancho mínimo de pestaña (96 px).
- **Menú de la llave:** al hacer clic se abre un menú chico, en el estilo del menú de rutas, con:
  - La lista de secretos cargados.
  - La acción **Descargar de esta consola**. Escribe `termia-secreto descargar` más Enter en la consola, y la consola queda marcada como con texto escrito, igual que al abrir una ruta.
  - La acción solo se habilita si la consola está en el prompt sin nada escrito, la misma regla que decide si una ruta hace `cd`. Si no, aparece deshabilitada y explica por qué: `Termina lo que está corriendo o borra lo escrito`.
- **Consola nueva:** nace sin secretos. Cada consola tiene los suyos.

### Seguridad

- El valor recorre solo dos caminos: del teclado a `security` (al guardar) y de `security` a la shell (al cargar). Nunca pasa por el JavaScript de TermIA, por el IPC ni por la salida de la consola. La interfaz solo recibe nombres.
- `termia-secreto` llama a `security` con un arreglo de argumentos, sin armar texto que la shell vuelva a interpretar.
- El botón de descargar escribe un texto fijo. No mete en la consola nada que venga de la marca ni de otro lado.
- La marca `633;S` exige el nonce: un programa que imprima una marca falsa sin el nonce no puede hacer aparecer ni desaparecer la llave. **Resuelto:** el nonce ya no viaja en el entorno de la shell. TermIA lo deja en un archivo de un solo uso (0600, en una carpeta 0700 propia de la consola) y pasa solo su ruta en `TERMIA_NONCE_FILE`; la zsh lo lee y lo borra al arrancar, antes de cargar cualquier archivo del usuario, y lo guarda en una variable sin exportar. Un programa de la consola que lea el entorno con `ps -E` solo ve la ruta de un archivo que ya no existe, así que no puede falsificar marcas.

### Pruebas

- **Unitarias (Vitest):**
  - El analizador de la marca `633;S`: lista válida, lista vacía, sin nonce, con nonce ajeno, con nombres inválidos y con más de 32 entradas.
  - El reducer: la marca reemplaza la lista y la consola que termina queda sin secretos.
  - La pestaña: la llave aparece y desaparece, y su texto al pasar el mouse.
  - La regla que habilita "Descargar".
- **Integración (zsh, con el arnés de `tests/integration` que carga `HOOKS_FILE`):**
  - `cargar`, `descargar`, `lista` y `borrar` contra un **llavero temporal** (`security create-keychain` en una carpeta temporal, borrado al terminar). Nunca contra el llavero de sesión.
  - `borrar` necesita responder la confirmación a mitad del comando. El arnés (`runShell` en `tests/integration/helpers.ts`) hoy solo escribe una línea en cada prompt, así que se extiende para escribir una respuesta cuando aparezca un texto dado. Se prueban `s` (borra) y `n` (no borra).
  - La salida de la consola no contiene el valor en ningún momento.
  - Se rechazan nombres y variables inválidos.
  - El historial: con un `HISTFILE` temporal y en los tres modos (sin opciones, `inc_append_history` y `share_history`), las líneas con secretos no llegan al archivo, ni siquiera tras `fc -W`. Las líneas `termia-secreto` sí llegan.
  - Claude Code sin secretos: con un `claude` **falso**, un script en un `PATH` temporal que solo informa si ve la variable, en estos casos: `claude`, `claude -p x`, ruta absoluta, `command claude`, `env X=1 claude`, `X=1 claude`, un alias, `cd x && claude` y `echo hola | claude`. En todos, el falso no ve el secreto, y la shell lo recupera en el prompt siguiente. Además, `echo claude` y `./script` sí lo ven. **Las pruebas nunca ejecutan el `claude` real.**
- **Punta a punta (Playwright):** en una consola se carga un secreto del llavero temporal; aparece la llave. Otra consola no la tiene. "Descargar" hace que desaparezca.
- **Manual, a cargo del usuario:** `guardar` con el llavero real, porque `security` pide el valor por teclado. También el primer permiso de macOS al leer un ítem creado en Acceso a Llaveros.

## Decide quien construye

- Cómo apuntar las pruebas al llavero temporal. Por ejemplo, con una variable de shell no exportada que la app nunca define y que la función agrega como último argumento de `security`. `guardar` no la necesita: con `-w` al final no admite el llavero como argumento, y por eso se prueba a mano.
- Cómo leer la cuenta del ítem y cómo leer la salida de `dump-keychain`.
- La lista exacta de patrones del historial, a partir del mínimo de arriba.
- Las palabras que se saltan al detectar Claude Code, a partir de la lista de arriba.
- Si se agrega autocompletado de subcomandos y nombres (solo si el usuario tiene `compdef` cargado).
- El ícono, el color de la llave y los textos exactos, en el tono de los mensajes actuales.

## Decisiones de Claude que el usuario puede corregir

1. Claude Code corre sin los secretos. La lista por defecto es `(claude)` y se cambia con `termia_sin_secretos` en el `.zshrc`.
2. TermIA filtra del historial las líneas con pinta de secreto, solo en sus propias consolas.
3. Las líneas `termia-secreto …` sí quedan en el historial, porque no llevan valores.
4. `guardar` no carga el secreto: son dos pasos.
5. Si un nombre ya existe con otra variable, `guardar` se niega en vez de reemplazarlo.
6. Al abrir `claude` con secretos cargados, una línea avisa que corre sin ellos.
7. El comando se llama `termia-secreto`.
8. En esta iteración no hay vista "Secretos" en la barra lateral.
9. `borrar` pide confirmación.
10. `descargar` deja la variable vacía; no devuelve el valor que tenía antes de cargar.
11. La lista de variables prohibidas es un mínimo: incluye las que cambian cómo carga código una shell o un intérprete (Python, Node, Perl, Ruby, git).
