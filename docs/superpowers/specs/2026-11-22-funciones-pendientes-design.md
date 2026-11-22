# TermIA: las funciones pendientes (diseño)

- **Fecha:** 2026-11-22.
- **Base:** `main` local, con el prototipo 1, los secretos y los avisos de Claude Code.
- **Rama:** `funciones-pendientes`.
- **Quién decidió:** el usuario pidió construir todas las funciones pendientes de una vez y dejó las decisiones a Claude ("tomas las decisiones que mejor convengan… luego valido"). Todo lo que sigue es decisión de Claude, para revisar después.

## Intención

Tener una versión completa de TermIA para usarla en el trabajo diario y ajustar sobre la marcha. Faltan seis funciones, que se acordaron en este orden:

1. La rama y el estado de git de cada consola.
2. Explicar el último error con Claude Code.
3. Las sesiones de Claude Code por proyecto, para retomarlas.
4. `caffeinate`, los servicios propios y un ícono en la barra de menú.
5. Los puertos que escuchan y el reenvío en el router.
6. Los merge requests y pipelines.

Además se habilita la vista **Consolas abiertas**, que el usuario nombró en la visión original y que hoy está deshabilitada.

## Objetivos

- Cada vista de la barra de actividad funciona. Hoy solo funciona Rutas.
- Nada de esto congela la ventana. Toda llamada a un programa externo tiene un tiempo límite y corre fuera de la interfaz.
- Lo que depende de herramientas personales (un monitor propio, un script de reenvío de puertos) se configura en un archivo local, fuera del repo. El código publicado no nombra esas herramientas.

## No objetivos

- Que TermIA haga commits, push o merges. Solo muestra el estado.
- Editar la configuración de las herramientas externas.
- Dividir la pantalla, restaurar las pestañas al reabrir, temas o ajustes con interfaz gráfica.
- Que la app siga viva en la barra de menú después de cerrar la ventana.

## Anti-objetivos

Fracasa, aunque funcione, si:

- Una consulta lenta (git en un repo enorme, un servidor que no responde, una página del router colgada) bloquea la ventana o deja procesos colgados.
- Abre un puerto a internet sin que el usuario lo confirme, o toca una regla del router marcada como protegida.
- Le manda a Claude un token que apareció en la salida de un comando.
- El token de GitLab llega a la interfaz, a un archivo o a un registro.
- Mata un `caffeinate` de otro programa, por ejemplo el de Claude Code, sin que el usuario lo pida.
- `git status` en un repo ajeno ejecuta un comando definido en la configuración de ese repo.

## Piezas comunes

### Ejecutar programas externos

Un solo módulo en el proceso principal, `exec/run.ts`, lanza todos los programas:

- Nunca pasa por una shell: siempre recibe el ejecutable y los argumentos por separado.
- Tiene un tiempo límite obligatorio. Al vencer, mata el **grupo de procesos** completo, porque un hijo colgado no debe sobrevivir al padre.
- Corta la salida en un tamaño máximo.
- Devuelve el código de salida, la salida, los errores y si venció el tiempo.

### El PATH de la shell de login

Una app abierta desde el Dock no tiene en el PATH Homebrew ni `~/.local/bin`. Al primer uso, el proceso principal le pide el PATH a la shell del usuario, en modo de login e interactiva y con un tiempo límite de 5 s. Lo lee entre dos marcas para ignorar lo que imprima el `.zshrc`, y lo guarda para el resto de la sesión. Si falla, usa el PATH del proceso más `/opt/homebrew/bin`, `/usr/local/bin` y `~/.local/bin`.

Los programas se lanzan con ese PATH y sin las variables `ELECTRON_*`, `TERMIA_*`, `CLAUDECODE` ni `CLAUDE_*`, igual que las consolas.

### El archivo de configuración local

`config.json` vive en la carpeta de datos de TermIA (`~/Library/Application Support/TermIA/`), no en el repo. Si no existe o es inválido, las funciones que dependen de él muestran cómo configurarlas, y el resto de la app sigue igual. Las claves están en español:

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
  "gitlab": { "secreto": "gitlab" }
}
```

- Cada comando es una lista: el ejecutable va primero y después los argumentos. Si el ejecutable no trae ruta, se busca en el PATH de la shell de login.
- `{puerto}` es el único reemplazo permitido, y siempre vale un número de 1 a 65535 ya validado.
- Se valida al leerlo: tipos, largos máximos, como mucho 10 servicios y ningún carácter de control.
- Se vuelve a leer cada vez que se abre una vista que lo usa, así que no hace falta reiniciar la app.

### La barra de actividad

Cada ícono abre su vista en la barra lateral. Un clic en el ícono de la vista abierta oculta la barra, igual que en VS Code. Quedan seis vistas: Consolas, Rutas, Merge requests, Sesiones de Claude Code, Puertos y Sistema.

## 1. La rama y el estado de git

**Dónde se ve:** en una **barra de estado** nueva, bajo la consola activa. Las consolas del mismo repo comparten rama, así que ponerla en cada pestaña no ayuda a distinguirlas y le quita espacio al nombre. La pestaña muestra la rama solo en el texto que aparece al pasar el mouse.

```
⎇ main   ● 3   ↑39   ~/proyectos/termia                         ✓ 0,8 s
⎇ fix/ci  REBASE 2/5   ⚠ 1 conflicto                     ✗ 1  [Explicar]
```

- **Rama:** el nombre de la rama, o `HEAD` con el commit corto si se está en uno suelto (`detached`).
- **Cambios:** un punto con el total. Al pasar el mouse se ven los preparados, los sin preparar y los sin seguimiento.
- **Adelante y atrás:** `↑N` y `↓N` contra la rama remota. Si no tiene, dice "sin remota".
- **Operación en curso:** rebase (con el paso y el total si se conocen), merge, cherry-pick, revert o bisect.
- **Conflictos:** cuántos archivos quedan sin resolver.
- **Carpeta:** la actual, con `~` en vez de la carpeta personal.
- **Último comando:** `✓` o `✗` con el código de salida y la duración. Si falló, el botón "Explicar" (ver la sección 2).

**Cómo se consulta:** el proceso principal corre

```
git --no-optional-locks -c core.fsmonitor=false -c core.untrackedCache=false \
    -C <carpeta> status --porcelain=v2 --branch
```

- `--no-optional-locks` evita trabar a otro git que esté corriendo, como hace VS Code.
- `core.fsmonitor=false` impide que un repo ajeno ejecute su monitor de archivos al consultar el estado.
- Tiene un tiempo límite de 3 s. Si vence, se muestra solo la rama, leída con `git rev-parse --abbrev-ref HEAD`, y una marca de que el estado está incompleto.
- La operación en curso se deduce de los archivos de la carpeta `.git` (`rebase-merge`, `rebase-apply`, `MERGE_HEAD`, `CHERRY_PICK_HEAD`, `REVERT_HEAD`, `BISECT_LOG`).
- Las consolas que comparten repo comparten la consulta: el proceso principal guarda el resultado de cada raíz durante 1 s.

**Cuándo se actualiza:** al resolver el proyecto de una carpeta nueva, en cada prompt, al activar una pestaña y al volver a la ventana. Además, mientras la ventana tiene el foco, la consola activa se consulta cada 5 s. Así aparecen también los commits que hace Claude Code mientras trabaja. Nunca hay dos consultas a la vez para la misma consola.

## 2. Explicar el último error

**Qué hace:** cuando un comando sale con un código distinto de 0, la barra de estado muestra "Explicar". También se llega con ⇧⌘E. TermIA le manda a Claude Code la línea de comando, el código de salida, la carpeta y la salida del comando, y muestra la explicación en un panel sobre la barra de estado. Usa el inicio de sesión normal del usuario y descuenta de su plan, sin API key.

No se ofrece para el código 130, que es Ctrl-C.

**La salida del comando:** la integración de shell ya marca dónde empieza (133;C) y dónde termina (133;D) cada comando. TermIA pone un marcador de xterm.js en cada punto y, al terminar el comando, lee las líneas que quedaron entre los dos. Junta las líneas cortadas por el ancho de la pantalla y se queda con las últimas 200 líneas, hasta 12 000 caracteres. Si el comando usaba la pantalla alternativa (vim, htop), no hay salida que leer y se explica solo con la línea de comando.

**Antes de enviarla se ocultan los secretos:** los patrones conocidos de tokens se reemplazan por `[oculto]`. Son los de GitLab (`glpat-`), GitHub (`ghp_`, `github_pat_`, etc.), Anthropic (`sk-ant-`), OpenAI (`sk-`), AWS (`AKIA…`) y Slack (`xox?-`), las claves privadas PEM, los encabezados `Authorization` y `Bearer`, y los valores de `token=`, `password=` y `secret=`. Lo mismo vale para la línea de comando.

**Cómo se llama a Claude:**

```
claude -p --output-format text --no-session-persistence --tools "" \
       --strict-mcp-config --setting-sources project
```

- La pregunta entra por la entrada estándar, nunca como argumento.
- Sin herramientas (`--tools ""`) y sin servidores MCP: Claude solo lee lo que se le manda y responde.
- `--no-session-persistence` evita que cada explicación aparezca como una sesión en la vista de sesiones.
- `--setting-sources project`, con una carpeta vacía de TermIA como carpeta de trabajo, evita que se disparen los hooks del usuario (avisos, monitores) por una consulta interna. El inicio de sesión no depende de esos ajustes.
- La instrucción pide responder en español, en texto plano, en menos de 12 líneas: qué falló y cómo arreglarlo.
- Tiene un tiempo límite de 120 s, y el panel tiene un botón para cancelar. Se permite una explicación a la vez.
- El ejecutable `claude` se busca en el PATH de la shell de login.

**El panel:** muestra el comando, la explicación (o "Claude está mirando el error…") y los botones Copiar y Cerrar. Escape lo cierra. El texto se muestra como texto, nunca como HTML.

## 3. Las sesiones de Claude Code

**La vista "Sesiones de Claude Code"** lista las sesiones del proyecto de la consola activa, de la más reciente a la más antigua. Un interruptor muestra las de todos los proyectos. Cada sesión muestra:

- su título: el que generó Claude (`ai-title`), y si no tiene, el último pedido del usuario;
- hace cuánto se usó, la rama de git y la carpeta, si no es la raíz del proyecto.

**Retomar:** un clic abre una consola nueva en la carpeta de la sesión y, cuando aparece el primer prompt, escribe `claude --resume <id>`. El id se valida como UUID antes de escribirlo.

**Cómo se leen:** de `~/.claude/projects/`. Cada carpeta corresponde a una carpeta de trabajo, con los caracteres que no son letras ni números cambiados por `-`. Por cada archivo `.jsonl`:

- se leen solo los últimos 256 KB, y los primeros 64 KB si falta el título, porque hay sesiones de más de 20 MB;
- se toman `ai-title`, `last-prompt`, `cwd` y `gitBranch`, y la fecha de modificación del archivo;
- una sesión es del proyecto si su `cwd` es la raíz o está dentro de ella;
- se guardan en memoria por ruta, tamaño y fecha, para no volver a leer lo que no cambió;
- se muestran como mucho 50 por proyecto y 100 en total;
- el texto se limpia de caracteres de control y se corta.

Se actualiza al abrir la vista, al cambiar el proyecto activo y cada 30 s mientras está abierta.

## 4. Sistema: `caffeinate`, servicios y la barra de menú

### `caffeinate`

- **El de TermIA:** un interruptor "Mantener la Mac despierta" lanza `caffeinate -dims -w <pid de TermIA>`. Con `-w`, se apaga solo si TermIA termina o se cae. Apagar el interruptor lo mata.
- **Los de otros programas**, en modo lectura: TermIA lee `pmset -g assertions` y muestra cada proceso que impide el reposo, qué impide y desde hace cuánto. Para los `caffeinate` también dice quién los lanzó, leyendo el proceso padre con `ps`.
- **Huérfanos:** un `caffeinate` cuyo padre es launchd (PID 1) quedó sin dueño. Ese sí tiene el botón "Terminar", con confirmación. Así se puede cerrar uno olvidado hace días sin arriesgar el de Claude Code, que tiene a `claude` de padre.

### Servicios propios

Vienen de `servicios` en `config.json`. Cada uno muestra:

- su estado: el comando `estado` sale con 0 si está encendido. Se consulta cada 30 s, con un tiempo límite de 5 s;
- botones para encender y apagar, que corren `encender` y `apagar` con un tiempo límite de 60 s;
- un botón "Detalle", que corre `detalle` con un tiempo límite de 15 s y muestra lo que imprime.

Mientras corre una acción, el botón se deshabilita y se ve que está trabajando. Si vence el tiempo, se mata el grupo de procesos y se muestra el error.

### Ícono en la barra de menú

Un ícono de plantilla de macOS, más el porcentaje de la ventana de 5 h de Claude como texto al lado. El menú tiene:

- los límites de Claude (5 h y 7 días) y la antigüedad del dato;
- "Mantener la Mac despierta", con una marca si está encendido;
- cuántos otros programas la mantienen despierta;
- cada servicio, con su estado y la opción de encenderlo o apagarlo;
- "Abrir TermIA" y "Salir".

El menú se vuelve a armar cuando cambia algo de lo que muestra. El ícono vive mientras vive la app.

## 5. Puertos

**La vista "Puertos"** lista los puertos TCP que escuchan, con `lsof -nP -iTCP -sTCP:LISTEN -F pcn` y un tiempo límite de 5 s. Se actualiza al abrirla, cada 5 s mientras está abierta y con un botón. Cada puerto muestra:

- el número, el proceso y su PID;
- **dónde escucha:** "todas las interfaces" (`*`, `0.0.0.0`, `::`), "solo esta Mac" (`127.0.0.1`, `::1`) o la dirección concreta;
- **en qué consola corre**, si el proceso desciende de la shell de alguna pestaña. Se calcula con el árbol de procesos de `ps`;
- **acciones:** abrir `http://localhost:<puerto>` en el navegador, copiar la URL y terminar el proceso (SIGTERM, con confirmación). `lsof` solo ve los procesos del usuario.

**Reenvío en el router**, si `puertos.reenvio` está configurado:

- **"Leer reglas"** corre `listar` a pedido, nunca solo, porque tarda varios segundos. Se espera una regla por línea, con el formato `ON|OFF <protocolo> <externo> -> <ip>:<interno> <nombre>`, y opcionalmente `[protegida]` al final. Las líneas que no siguen ese formato se muestran tal cual.
- **"Abrir en el router"**, en cada puerto que escucha. Antes pide confirmación: "Esto expone el puerto N a internet". Si el puerto escucha solo en esta Mac, la confirmación avisa que el router no le va a llegar sin un relé.
- **"Cerrar"**, en cada regla leída que no esté protegida. A las protegidas TermIA nunca les ofrece cerrar. El script tampoco las toca.
- A `abrir` y `cerrar` solo se les pasa un número de puerto validado. El tiempo límite es de 90 s, y se muestra lo que imprimió el comando.

## 6. Merge requests y pipelines

**La vista "Merge requests"** es para el repo de la consola activa. Sabe de dónde es el repo por su remota `origin`:

- **GitHub:** usa `gh`, con su propio inicio de sesión. TermIA no toca ningún token.
- **GitLab** (`gitlab.com` o un host listado en `gitlab.hosts`): usa la API REST v4 sobre HTTPS, sin seguir redirecciones, porque una redirección a otro sitio se llevaría el token. Un host que tiene "gitlab" en el nombre pero no está listado no recibe el token: la vista explica cómo agregarlo. Así, un repo cuya remota apunte a un servidor ajeno no puede llevarse el token. (Cambio de la revisión de la tarea 14, el 2026-11-22.) El token sale del Llavero, del ítem `termia:<gitlab.secreto>` (por omisión, `termia:gitlab`), con `/usr/bin/security find-generic-password -s termia:gitlab -w`. El mismo ítem se crea con `termia-secreto guardar gitlab GITLAB_TOKEN`. Basta con el permiso `read_api`.

**Qué muestra:**

- **Esta rama:** su MR o PR abierto, si tiene, con su estado (borrador, aprobado). Debajo, el último pipeline de la rama, con su estado. Si falló, los jobs que fallaron y su motivo, y los errores del YAML si el pipeline ni siquiera arrancó.
- **Abiertos:** los MR o PR abiertos del repo, como mucho 30, del más reciente al más antiguo, con autor, rama y estado del pipeline.
- Un clic abre el MR, el pipeline o el job en el navegador. La URL se valida: tiene que ser HTTPS y del mismo host de la remota.

Se actualiza al abrir la vista, al cambiar el repo activo, cada 60 s mientras está abierta y con un botón.

**El token de GitLab:**

- lo lee solo el proceso principal, justo antes de cada consulta, y lo descarta al terminarla;
- nunca llega a la interfaz, a un archivo ni a un registro;
- si el Llavero no lo tiene, la vista explica cómo guardarlo.

Es una excepción deliberada a la regla de los secretos, según la cual los valores nunca pasan por TermIA: aquí TermIA es el cliente que los usa.

**Datos de trabajo:** TermIA no guarda nada de lo que lee de GitLab ni de GitHub, y solo lo muestra en la ventana. Mientras no haya un token guardado, la vista de GitLab no muestra nada. Esa decisión sigue siendo del usuario.

## 7. Consolas abiertas

La vista lista las consolas agrupadas por proyecto. Cada una muestra su color, su nombre, el estado de Claude Code, la rama y el comando en curso. Un clic la activa.

## Seguridad

- Todo lo que llega a la interfaz desde el proceso principal se arma con tipos fijos. Los textos externos (títulos de sesiones, nombres de procesos, MRs, salida de comandos) se limpian de caracteres de control y se cortan.
- Todo lo que la interfaz le pide al proceso principal se valida en `validate.ts`: rutas absolutas, puertos numéricos, UUID, PID numérico y que sea de un proceso que se acaba de listar.
- La interfaz no puede pedir que se ejecute un comando arbitrario. Solo puede pedir acciones con nombre (encender el servicio N, abrir el puerto P), y el comando sale de `config.json` en el proceso principal.
- Terminar un proceso solo vale para los PID que aparecieron en el último listado de puertos o de huérfanos.
- Para abrir URLs se usa la lista de esquemas que ya existe (`asExternalUrl`): `http://localhost` para los puertos, y `https` del mismo host para GitLab y GitHub.

## Pruebas

- **Unitarias**, para cada parser: el `status --porcelain=v2` de git, `pmset -g assertions`, `lsof -F`, las reglas del router, las URL de las remotas, las líneas de las sesiones, el ocultado de secretos y la validación de `config.json`. También para `run.ts`, con su tiempo límite y la muerte del grupo de procesos.
- **De integración:** git contra repos temporales reales, con cambios, sin remota, con rebase en curso y en un commit suelto, y `run.ts` contra procesos reales.
- **De punta a punta:** la barra de estado en un repo temporal, "Explicar" con un `claude` falso, cada vista con datos falsos (carpeta de sesiones falsa y `config.json` de prueba con comandos falsos) y la barra de menú.
- **Nunca** se llama al `claude` real, a `gh`, al router ni a GitLab en las pruebas. Las variables que apuntan a los falsos solo valen en desarrollo o en la variante de prueba, como las que ya existen.

## Lo que queda al constructor

- Los nombres de los módulos y componentes, y el detalle del CSS. Debe seguir el estilo actual.
- Los textos de la interfaz, en español y con ortografía completa.
- El dibujo del ícono de la barra de menú.
