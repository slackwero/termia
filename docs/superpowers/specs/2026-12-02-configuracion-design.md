# Configuración de TermIA

Diseño del 2026-12-02. Las decisiones del usuario se marcan como tales; el resto son propuestas de Claude que el usuario aprueba al aprobar este documento.

## Para qué

El usuario quiere poder ajustar partes de TermIA sin tocar código. Su ejemplo: dejar los límites de Claude solo como número («21 %»), sin la barrita. También quiere apagar, por separado, reabrir las consolas y retomar las sesiones de Claude, dos cosas de la función siguiente. Pidió además que Claude propusiera otros ajustes, y los aprobó todos («me sirven todos»).

Hoy no hay ninguna pantalla de ajustes. `config.json` existe, pero se edita a mano y es para las herramientas del usuario (servicios, reenvío de puertos, GitLab). Todo lo demás está fijo en el código.

## Qué se ve

- **Una pestaña «Configuración»** en la tira, junto a las consolas y los editores (decisión del usuario: «como una pestaña»).
  - Solo hay una a la vez: abrirla de nuevo activa la que ya está.
  - Se cierra con su ×, con ⌘W o con su atajo.
- **Cómo se abre:**
  - con **⌘,** (el atajo estándar de macOS), en el menú TermIA › «Ajustes…»;
  - con un **engranaje al pie de la barra de actividad**.
- **Contenido:** secciones con título. Cada fila tiene un nombre, una línea que explica qué hace y su control:
  - un interruptor para sí o no;
  - un selector de opciones para los límites;
  - un campo numérico con flechas para los números.
  - Al lado de cada ajuste que no tiene su valor por omisión aparece «Restablecer».
- **Se aplica al instante,** también en las consolas ya abiertas. No hay botón «Guardar» ni hace falta reiniciar.

```
⚙ Configuración
──────────────────────────────────────────────────────────
Barra superior
  Límites de Claude         Barra y número · Solo número · Ocultos
  Música                    [■]   Spotify [■]   YouTube Music [■]
Al cerrar y abrir
  Cerrar la última consola cierra TermIA          [■]
  Abrir TermIA al iniciar sesión en la Mac        [ ]
Terminal
  Tamaño de letra           [ 13 ▴▾ ]
  Interlineado              [ 1,25 ▴▾ ]
  Cursor que parpadea       [■]
  Líneas que se guardan     [ 10.000 ▴▾ ]
Avisos de Claude
  Notificación de macOS     [■]
  Sonido                    [■]
  Número en el Dock         [■]
Otros
  Atajos en la barra del editor                   [■]
  Ícono en la barra de menú de macOS              [■]
```

## Los ajustes

Los aprobó todos el usuario. Los valores por omisión son el comportamiento de hoy.

| Ajuste | Valores | Por omisión | Qué hace |
|---|---|---|---|
| Límites de Claude | `barra-y-numero`, `solo-numero`, `ocultos` | `barra-y-numero` | Con `solo-numero`, cada límite muestra su etiqueta y el número («5 h 21 %»), sin la barrita. Con `ocultos`, no se ve nada de los límites, tampoco Clawd. El ícono de la barra de menú los sigue mostrando. |
| Música | sí o no | sí | Apagada, no se muestra y TermIA no consulta ninguna de las dos apps. |
| Música: Spotify | sí o no | sí | Apagado, no se corre ningún `osascript`. |
| Música: YouTube Music | sí o no | sí | Apagado, no se lanza el adaptador del "Ahora suena". |
| Cerrar la última consola cierra TermIA | sí o no | sí | Apagado, al quedar sin pestañas se abre una consola nueva en `~` (el comportamiento de `3584f89`). |
| Abrir TermIA al iniciar sesión | sí o no | no | Usa el inicio de sesión de macOS (`app.setLoginItemSettings`). El interruptor muestra lo que macOS tiene de verdad, porque también se puede cambiar en Ajustes del Sistema › General › Ítems de inicio. |
| Tamaño de letra | 10 a 24, de a 1 | 13 | Lo cambia en todas las consolas abiertas, y cada una se reajusta a su espacio. |
| Interlineado | 1,0 a 2,0, de a 0,05 | 1,25 | Igual. |
| Cursor que parpadea | sí o no | sí | Igual. |
| Líneas que se guardan | 1.000 a 100.000, de a 1.000 | 10.000 | El historial hacia arriba de cada consola. Si se achica, las consolas abiertas pierden las líneas más viejas que sobran. |
| Notificación de macOS | sí o no | sí | Los avisos de Claude como notificación. El aviso en la pestaña y en Consolas sigue siempre. |
| Sonido | sí o no | sí | El sonido de esa notificación. Sin notificación no hay sonido, así que se ve desactivado. |
| Número en el Dock | sí o no | sí | El número de avisos pendientes en el ícono del Dock. Apagado, el número se borra. |
| Atajos en la barra del editor | sí o no | sí | Los de `EditorShortcuts`. Apagados, la barra vuelve a mostrar solo el archivo y el cursor. |
| Ícono en la barra de menú | sí o no | sí | Apagado, el ícono desaparece de la barra de menú. Encendido, vuelve. |

**Llegan después, con sus funciones** (decisión de Claude: un interruptor de algo que todavía no existe confundiría):

- **«Reabrir las consolas al volver a abrir TermIA»** y **«Retomar las sesiones de Claude»**: con la función de reabrir consolas, que es la siguiente. El usuario pidió que se puedan apagar por separado. Retomar solo cuenta si se reabren las consolas, así que se ve desactivado si no.
- **El interruptor de las sugerencias en línea:** con esa función.

## Decisiones de Claude tras la revisión del diseño

- **La pestaña Configuración cuenta como cualquier otra pestaña para el cierre.** Hoy TermIA sigue abierta mientras quede alguna pestaña: si queda un archivo en el editor, no se cierra. Configuración se suma a esa regla.
  - Con el ajuste encendido, TermIA se cierra cuando no queda ninguna pestaña: ni consolas, ni editores, ni Configuración.
  - Con el ajuste apagado, al quedar sin pestañas se abre una consola nueva en `~`.
  - Cerrar la última consola con Configuración abierta deja a Configuración activa.
  - Para el orden de las pestañas, Configuración se inserta a la derecha de la activa, como un editor, y nunca se fija.
- **⌘, y «Ajustes…»** son una acción de menú más (`MenuAction`), igual que las demás. Sin ventana no hay a quién abrírsela, y TermIA no queda en segundo plano sin ventana, así que no hace falta un caso especial.
- **Los interruptores de la música son tres ajustes independientes.**
  - Con «Música» apagado, los de Spotify y YouTube Music se ven desactivados, pero conservan su valor.
  - Con «Música» encendido y los dos apagados, es lo mismo que apagado: no se muestra nada y no se consulta nada.
- **Reactivar un ajuste muestra el estado actual.** El número del Dock y el ícono de la barra de menú guardan su estado aunque estén apagados. Apagar solo oculta: al volver, el Dock muestra los avisos pendientes de ese momento y el ícono, los últimos límites y el estado del sistema.
- **Clawd en la barra superior** solo acompaña a los límites, no tiene otra función. Con `ocultos` desaparece junto con ellos. Si también la música está oculta, la barra superior queda con el título y sus dos botones, y eso está bien.

## Dónde se guarda

- **Archivo:** `ajustes.json`, en la carpeta de datos de TermIA (`~/Library/Application Support/TermIA/`), aparte de `config.json`, para no pisar lo que el usuario escribe a mano. Se escribe con `writeJsonAtomic` (`src/main/store/jsonFile.ts`), igual que las rutas.
- **Contenido:**
  - solo los ajustes que difieren de su valor por omisión, más `"version": 1`;
  - un ajuste ausente vale su valor por omisión;
  - una clave desconocida se ignora;
  - un valor inválido (fuera de rango o de otro tipo) se ignora y vale su valor por omisión;
  - un archivo ilegible o con JSON roto deja todo por omisión, y no se sobrescribe hasta que el usuario cambia algo.
- **La excepción es el inicio de sesión:** no se guarda en el archivo, porque la fuente de verdad es macOS.

## Cómo funciona

- **El proceso principal es el dueño de los ajustes:**
  - los lee al arrancar, antes de crear la ventana, el ícono y la música;
  - valida cada cambio que llega de la interfaz, como todo el IPC (`src/main/validate.ts`): la clave tiene que ser conocida y el valor, de su tipo y rango;
  - guarda, aplica lo que le toca y le avisa a la interfaz con `settings:changed`.
- **Lo que aplica el proceso principal:**
  - el ícono de la barra de menú (crearlo o destruirlo);
  - el inicio de sesión;
  - la música (arrancar o parar cada fuente);
  - los avisos: notificación, sonido y Dock.
- **Lo que aplica la interfaz:**
  - los límites;
  - mostrar u ocultar la música;
  - las opciones de xterm en todas las consolas (`fontSize`, `lineHeight`, `cursorBlink` y `scrollback`, cambiadas en vivo, con un reajuste de tamaño);
  - los atajos del editor;
  - qué pasa al quedar sin pestañas.
- **Al abrir TermIA,** la interfaz pide los ajustes antes de crear la primera consola, así nace con el tamaño de letra correcto.

## Restricciones

- Todo el texto visible está en español, con ortografía completa.
- El IPC acepta solo claves y valores de una lista fija. Un ajuste nunca puede llevar una ruta, un comando ni un texto libre.
- Las pruebas nunca cambian el inicio de sesión real de macOS, ni crean ni quitan el ícono real fuera de su ventana de prueba. El inicio de sesión se reemplaza por uno falso en pruebas, con el patrón de `src/main/testOverrides.ts`.
- Lo publicado (código, README, este documento) no lleva datos personales.

## Enfoques

- **Una pestaña de Configuración (elegido por el usuario).** Es como VS Code y encaja con las pestañas de consolas y editores. Los cambios se ven en vivo en la misma ventana.
- **Una ventana aparte, como Ajustes de macOS.** Se descartó porque tapa la ventana mientras se ajusta.
- **Seguir con `config.json` a mano.** Se descartó porque el usuario quiere interruptores, no editar JSON. `config.json` sigue igual para lo que ya tiene.

## Pruebas

- **Unitarias:**
  - leer `ajustes.json`: valores por omisión, claves desconocidas, valores inválidos y archivo roto;
  - validar los cambios;
  - qué ajustes aplica el proceso principal (ícono, inicio de sesión falso, música y avisos), con objetos falsos.
- **De punta a punta:**
  - ⌘, y el engranaje abren la pestaña, y una segunda vez activan la misma;
  - cada ajuste se ve aplicado:
    - los límites solo como número u ocultos;
    - la música oculta, con los programas falsos de la música, que dejan de recibir consultas;
    - el tamaño de letra de una consola abierta;
    - los atajos del editor ocultos;
    - al cerrar la última consola, se abre una nueva en `~`;
  - «Restablecer» vuelve al valor por omisión;
  - los ajustes sobreviven a cerrar y abrir TermIA con la misma carpeta de datos.

## Fuera de alcance

- Temas o colores, la tipografía, los atajos de teclado y los ajustes por proyecto.
- Importar o exportar ajustes.
- Mover a esta pantalla lo de `config.json`.

## Lo que queda para quien construye

- El aspecto exacto de los controles, siguiendo el estilo de TermIA (`styles.css`).
- El ícono del engranaje.
- Los nombres de archivos, componentes y claves internas, siguiendo los patrones del proyecto: un servicio en `src/main/`, su registro en `ipc.ts`, su API en `src/shared/api.ts` y el preload.
