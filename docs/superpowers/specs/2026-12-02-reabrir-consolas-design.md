# Reabrir las consolas

Diseño del 2026-12-02. Las decisiones del usuario se marcan como tales. El resto son propuestas de Claude, que el usuario aprueba al aprobar este documento.

## Para qué

El usuario cierra TermIA entera y, al volver a abrirla, quiere encontrar lo mismo: «cuando la vuelva a abrir me mantenga abiertas las consolas que estaban abiertas cuando cerré todo». En sus consolas suele tener sesiones de Claude Code y la shell en carpetas de proyectos.

Hoy TermIA arranca siempre con una sola consola en `~`. Entre una apertura y otra solo se guardan las favoritas, las recientes y los colores elegidos.

## Qué se ve

- **Al abrir TermIA vuelven las pestañas que había al cerrarla, en el mismo orden:**
  - cada consola en su carpeta, con su nombre manual y fijada si lo estaba;
  - los archivos que estaban abiertos en el editor;
  - la pestaña Configuración, si estaba abierta.
- **Sigue activa la pestaña que lo estaba.**
- **Los colores automáticos de los proyectos vuelven iguales,** salvo que dos choquen. Los elegidos a mano ya se guardan en `colors.json`.
- **Claude se retoma solo** (decisión del usuario: opción A). Donde corría Claude al cerrar, la consola escribe sola `claude --resume <sesión>` en su primer prompt. Es el mismo mecanismo que ya usa la vista Sesiones. Se descartó un botón «Retomar» en cada consola.
- **Dos interruptores nuevos en Configuración,** sección «Al cerrar y abrir» (el usuario pidió poder apagarlos por separado):

```
Al cerrar y abrir
  Cerrar la última consola cierra TermIA            [■]
  Abrir TermIA al iniciar sesión en la Mac          [ ]
  Reabrir las consolas al volver a abrir TermIA     [■]
  Retomar las sesiones de Claude                    [■]
```

| Ajuste | Por omisión | Qué hace |
|---|---|---|
| Reabrir las consolas al volver a abrir TermIA | sí | Apagado, TermIA arranca como hoy, con una consola en `~`. Tampoco guarda nada, y borra lo que tenía guardado. |
| Retomar las sesiones de Claude | sí | Apagado, las consolas vuelven a su carpeta sin escribir `claude --resume`, y TermIA no busca ni guarda sesiones. Con «Reabrir» apagado se ve desactivado, pero conserva su valor, igual que los interruptores de la música. |

**Decisión de Claude:** los dos vienen encendidos. Para los ajustes de Configuración, la regla era que el valor por omisión fuera el comportamiento de siempre. Esta es una función nueva que el usuario pidió para usarla.

## Qué no vuelve

- **Lo que había en pantalla** ni el historial hacia arriba, porque puede traer secretos. Lo propuso Claude y el usuario no lo objetó.
- **Los comandos que corrían, salvo Claude.** Un `npm run dev` o un servidor no se vuelven a correr solos: repetir un comando sin que el usuario lo vea puede hacer daño.
- **Los secretos cargados con `termia-secreto`.** Hay que volver a cargarlos.
- **Los cambios sin guardar del editor.** Se pierden como hoy, y el diálogo de salida ya avisa. El archivo se reabre con lo que tiene en el disco.
- **Las consolas cuya shell ya había terminado** (las que quedan abiertas con «La shell terminó con código…»).
- **El turno que Claude estaba trabajando.** Se retoma la conversación y Claude espera al usuario: no sigue solo lo que hacía.

## Casos

- **La carpeta de una consola ya no existe:** la consola abre en `~`, sin Claude, con una línea tenue en la consola que lo dice. Es como la de «La shell terminó con código…».
- **La sesión de Claude no tiene transcripción** (Claude se abrió y no se le escribió nada): se abre solo la shell, porque `claude --resume` fallaría.
- **Un archivo del editor ya no existe:** no se reabre.
- **El archivo guardado está roto o es ilegible:** TermIA arranca como hoy.
- **No se pudo abrir ninguna consola y no quedó ninguna pestaña:** se abre una consola en `~`, como hoy. Si eso también falla, se muestra el aviso de error de siempre.
- **El usuario cierra la última pestaña a mano** y TermIA se cierra (con «Cerrar la última consola cierra TermIA» encendido): no queda nada que reabrir, y la próxima vez arranca con una consola en `~`.
- **La interfaz se cae y se recarga:** vuelve con las consolas que tenía al caerse, y Claude se retoma igual.
- **La Mac se apaga de golpe, o TermIA muere sin cerrarse:** vuelve lo último que se alcanzó a guardar (ver «Cuándo se guarda»).
- **«Abrir TermIA al iniciar sesión» está encendido:** al iniciar sesión en la Mac también vuelven las consolas, y Claude se retoma.
- **Un tope** de 30 consolas y 50 archivos, contra un archivo guardado que no es normal. Decisión de Claude: el usuario nunca tuvo tantas.

## Cómo sabe TermIA qué sesión de Claude corre en cada consola

**El `id` del protocolo de estado de Claude (OSC 7501) no sirve.** Se revisó en el ejecutable de Claude Code 2.1.334. Ese `id` identifica cada estado que Claude muestra, y a la conversación principal muchas veces no le pone ninguno. Además, el campo se corta a 32 caracteres, y un UUID de sesión tiene 36.

**Lo que sí sirve: `~/.claude/sessions/<pid>.json`.** Claude Code escribe un archivo por cada proceso, con su `pid`, su `sessionId`, su carpeta (`cwd`) y su tipo (`kind`, que vale `interactive` en una consola). Se comprobó con Claude Code 2.1.333 y 2.1.334: el `sessionId` de la sesión en curso estaba en el archivo de su proceso. No está documentado. Igual que con OSC 7501, su lectura vive en un solo archivo de TermIA: si Anthropic lo cambia, solo se toca ese.

**Cómo se encuentra:**
- el proceso principal conoce el pid de la shell de cada consola (`PtyManager.shellPids()`);
- con la lista de procesos (pid y padre), un archivo de `~/.claude/sessions/` es de una consola si su proceso desciende de la shell de esa consola;
- un archivo solo cuenta si `kind` es `interactive`, el `sessionId` es un UUID, `cwd` es una ruta absoluta y existe la transcripción, `~/.claude/projects/<carpeta codificada>/<sessionId>.jsonl`. La carpeta se codifica igual que en la vista Sesiones (`encodeProjectDir`);
- si en una consola hay varios (un Claude lanzado desde otro), vale el más cercano a la shell de los que cumplen todo eso. Si ninguno cumple, la consola no tiene sesión.

**Nada de ese archivo llega a la shell como texto libre.** Lo único que se escribe en una consola es `claude --resume <UUID>`, después de comprobar que es un UUID (`isSessionId`), igual que hoy en Sesiones. La carpeta de la sesión solo se usa como carpeta de arranque de la consola, y pasa por la misma validación que cualquier otra (`resolveCwd`).

**Con Claude, la consola abre en la carpeta de la sesión,** porque `claude --resume` busca la sesión en la carpeta donde corre. Casi siempre es la misma carpeta de la consola. Se guardan las dos:
- si existe la de la sesión, la consola abre ahí y retoma Claude;
- si no existe la de la sesión pero sí la de la consola, abre en la de la consola, sin Claude;
- si no existe ninguna, abre en `~`, sin Claude.

En los dos últimos casos aparece la línea que dice que la carpeta ya no existe. El proyecto, el color y la rama salen de la carpeta donde la consola abre de verdad, igual que con cualquier consola.

## Dónde se guarda

- **Archivo:** `consolas.json`, en la carpeta de datos de TermIA, junto a `ajustes.json`. Se escribe con `writeJsonAtomic`, como los demás.
- **Contenido:** `"version": 1` y:
  - las pestañas en orden. Cada consola lleva su carpeta, su nombre manual, si está fijada y, si corría Claude, su sesión (UUID y carpeta). Cada editor lleva su raíz y su ruta relativa, las mismas que ya tiene en el store (`EditorTab.root` y `rel`), y se reabre con ellas. Configuración va sin datos;
  - cuál es la pestaña activa, como una marca en esa pestaña y no como una posición, porque las posiciones cambian si se descarta alguna entrada;
  - el color automático de cada proyecto abierto.
- **No lleva** lo que había en pantalla, los comandos, los secretos ni el entorno.
- **Al leerlo,** se descarta todo lo que no es válido: rutas que no son absolutas, tipos que no corresponden, textos demasiado largos, UUIDs mal formados y entradas por encima del tope. Si el archivo está roto, TermIA arranca como hoy.

## Cuándo se guarda

- **La interfaz es la dueña de las pestañas:** le manda al proceso principal la disposición cada vez que cambia algo. Eso es abrir, cerrar, mover o activar una pestaña, cambiar de carpeta, renombrar y fijar. También cada vez que una consola empieza o termina un comando, que es cuando Claude aparece o se va. Es un mensaje chico, así que se manda sin esperar.
- **El proceso principal es el dueño del archivo:**
  - con cada disposición que llega, busca las sesiones de Claude (asíncrono y con tiempo límite);
  - Claude escribe su archivo de sesión un momento después de arrancar, así que, mientras alguna consola tenga un comando en curso, el proceso principal vuelve a buscar cada 15 segundos;
  - escribe el archivo, juntando los cambios seguidos en una sola escritura, y no lo escribe si nada cambió.
- **Al cerrar, la foto queda fija:**
  - al final del manejador `close` de la ventana, si el cierre no se canceló (sin diálogo, o con el diálogo de comandos en curso respondido con «Salir»), el proceso principal busca las sesiones una última vez. Lo hace antes de cortar las shells, cuando Claude todavía corre. Si el usuario cancela, no se fija nada;
  - escribe el archivo y desde ahí ignora toda disposición que llegue tarde;
  - si el cierre viene de quedarse sin pestañas, la foto queda vacía.
- **Al caerse la interfaz,** se hace lo mismo antes de cerrar sus consolas. La interfaz recargada vuelve con esa foto.
- **Al abrir, la interfaz pide los ajustes y la foto antes de crear la primera consola,** en el mismo lugar donde hoy pide los ajustes:
  - si «Reabrir» está encendido y la foto tiene pestañas, la restaura;
  - si no, abre una consola en `~`.
- **Mientras restaura, la interfaz no manda disposiciones,** para no pisar la foto con una a medio armar.
- **Al restaurar:**
  - abre todas las consolas y arma la tira en el orden guardado, sin importar cuál termina de abrir primero;
  - aplica los nombres, las fijadas y la pestaña activa de una vez. Si la activa no se pudo abrir, se activa la que queda en su lugar en la tira, la misma regla que al cerrar una pestaña;
  - los editores se abren en su lugar de la tira;
  - el `claude --resume` va por el mismo camino que usa hoy Sesiones (el comando pendiente del primer prompt).

## Cambiar los interruptores con TermIA abierta

Decisión de Claude: los cambios rigen al instante, como todos los de Configuración.
- **Apagar «Reabrir»** borra `consolas.json` en ese momento, y desde ahí no se escribe nada.
- **Encenderlo** guarda la disposición actual de inmediato. El proceso principal siempre tiene la última disposición en memoria, aunque no la escriba.
- **Apagar «Retomar»** quita las sesiones del archivo y deja de buscarlas. Encenderlo vuelve a buscarlas.

## El diálogo de salida no cambia

Claude abierto cuenta como un comando en curso, así que al salir TermIA pregunta como hoy. Decisión de Claude: Claude puede estar a mitad de un turno, y cortarlo pierde ese turno aunque la conversación se retome.

## Restricciones

- Todo el texto visible va en español, con ortografía completa.
- La disposición que manda la interfaz se valida en el proceso principal, como todo el IPC (`src/main/validate.ts`): rutas absolutas, largos máximos, tipos de pestaña conocidos y el tope de pestañas.
- Lo único que TermIA escribe en una consola al restaurar es `claude --resume <UUID>`.
- Las pruebas nunca leen el `~/.claude` real ni corren el `claude` real:
  - de punta a punta, la carpeta personal es temporal, como hoy, y un `claude` falso escribe su archivo de sesión;
  - en las unitarias, la lista de procesos y los archivos se reemplazan por objetos falsos.
- Lo publicado (código, README, este documento) no lleva datos personales.

## Enfoques

- **La foto en el proceso principal, con la sesión sacada de `~/.claude/sessions/` (elegido).** El proceso principal ve los procesos, puede fijar la foto al cerrar antes de cortar las shells y ya es dueño de los demás archivos de TermIA. El usuario siguió con esta propuesta («sigue»).
- **La foto en el almacenamiento de la ventana (`localStorage`).** Se descartó porque desde la ventana no se ven los procesos, así que no hay cómo saber qué sesión corre en cada consola.
- **La sesión por el `id` de OSC 7501.** Se descartó porque ese `id` no es la sesión (ver arriba).
- **La sesión más nueva de la carpeta de la consola.** Se descartó porque se equivoca con dos Claude en el mismo proyecto, o con uno abierto en otra terminal.
- **Sobre qué hacer con Claude, el usuario eligió la opción A (retomar solo).** Se descartó un botón «Retomar» en cada consola.

## Pruebas

- **Unitarias:**
  - leer `consolas.json`: archivo válido, roto, con entradas inválidas y por encima del tope;
  - validar la disposición que llega por IPC;
  - buscar la sesión con procesos y archivos falsos. Los casos son descendiente directo e indirecto, de otra consola, `kind` distinto, UUID inválido, sin transcripción y dos candidatos;
  - la foto fija al cerrar ignora lo que llega después, y el cierre sin pestañas deja la foto vacía;
  - con «Reabrir» apagado no se escribe nada y se borra lo guardado; con «Retomar» apagado no se buscan sesiones;
  - restaurar en el store: el orden, la activa, nombres, fijadas, editores y Configuración, una consola que no abre y todas que no abren.
- **De punta a punta,** cerrando y abriendo TermIA con las mismas carpetas (`launchApp({ dirs })`):
  - dos consolas en dos carpetas, una renombrada y fijada, un archivo abierto y la segunda activa: vuelve todo igual;
  - con un `claude` falso que deja su archivo de sesión y su transcripción, la consola vuelve con `claude --resume <id>`;
  - con «Retomar» apagado, la consola vuelve sin el comando;
  - con «Reabrir» apagado, arranca con una consola en `~`;
  - una carpeta borrada abre en `~`, con la línea que lo explica;
  - tras una caída de la interfaz (`crash.spec`), vuelven las consolas.
- **Pruebas existentes que reabren TermIA con las mismas carpetas** (por ejemplo en `settings.spec` y `consoleMenu.spec`): hay que revisarlas, porque ahora vuelven con sus consolas.

## Fuera de alcance

- Lo que había en pantalla y el historial hacia arriba.
- La barra lateral y su vista. El ancho de la barra y el panel de herramientas ya se recuerdan.
- Volver a correr otros comandos.
- Retomar sesiones de Claude abiertas fuera de TermIA.
- Varias ventanas (TermIA tiene una).

## Lo que queda para quien construye

- Los nombres de archivos, canales de IPC y claves internas, siguiendo los patrones del proyecto: un servicio en `src/main/`, su registro en `ipc.ts`, su API en `src/shared/api.ts` y el preload.
- Cuánto se espera para juntar escrituras y el tiempo límite de cada búsqueda de sesiones.
- Cómo se lee la lista de procesos (`ps`, con tiempo límite), y su versión síncrona para el cierre.
- El texto exacto de la línea de la carpeta que ya no existe.
