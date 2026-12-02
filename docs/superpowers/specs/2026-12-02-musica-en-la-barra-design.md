# Música en la barra superior

Diseño del 2026-12-02. Las decisiones del usuario se marcan como tales; el resto son propuestas de Claude que el usuario aprueba al aprobar este documento.

## Para qué

Al usuario le gusta escuchar música mientras trabaja, sobre todo en **Spotify** y a veces en **YouTube Music** (la app oficial que se instala desde music.youtube.com con Chrome). Quiere manejarla sin salir de TermIA, desde la barra superior, y que **todo ocupe poco espacio** (decisión del usuario).

## Qué se ve

En el espacio vacío de la barra superior, entre el título y los límites de Claude:

```
TermIA    ⏮ ⏯ ⏭  [Mi Ranchito · Carden…]  1:23 ━━━━━○──── 3:47     🦀 5 h ▬ 6 %  7 días ▬ 24 %
```

- **Botones** ⏮ ⏯ ⏭: anterior, pausar o reanudar (el ícono cambia según el estado) y siguiente. Los pidió el usuario.
- **Barra del tiempo de la canción.** Un clic en cualquier punto salta ahí, y el círculo se arrastra hacia atrás o hacia adelante. Ambas cosas las pidió el usuario. Propuesta de Claude para que no tartamudee: al arrastrar, la canción salta al soltar, no en cada movimiento. Usa el mismo estilo que las barritas de los límites de Claude.
- **Tiempo transcurrido y total** a los lados de la barra, como `m:ss` (`h:mm:ss` desde una hora).
- **Nombre de la canción**, como «Canción · Artista»:
  - va en una franja fija y angosta; si no cabe, se desplaza solo, en bucle (decisión del usuario);
  - si cabe, se queda quieto (propuesta de Claude);
  - con «Reducir movimiento» activado en macOS no se desplaza y se corta con «…»;
  - al pasar el mouse muestra el nombre completo y la app, por ejemplo «Mi Ranchito · Cardenales Del Éxito — YouTube Music».
- **Sin carátula, volumen, aleatorio ni repetir.**
- **Con el teclado:** la barra del tiempo es un control deslizante (`role="slider"`). ← y → mueven 5 s y su valor se lee como tiempo («1:23 de 3:47»). Los botones tienen nombre accesible.
- **En una ventana angosta** (TermIA mide como mínimo 720 px), lo de la música se esconde por partes y nunca tapa los límites de Claude ni el título. Primero desaparecen los tiempos, después la barra y después el nombre. Los botones quedan siempre.

## Cuándo aparece

- **Solo Spotify y YouTube Music** (decisión del usuario). Se reconocen por su identificador:
  - Spotify: `com.spotify.client`.
  - YouTube Music: `com.google.Chrome.app.cinhimbnkkaeohfgghhklpknlkffjgod`, la app de Chrome. Ese identificador sale de la dirección de la app, así que es el mismo en cualquier Mac.
  - Todo lo demás se ignora, aunque suene: pestañas de YouTube, Safari, Meet, Apple Music. Un video nunca le quita el lugar a la música.
- **Solo si una de las dos está abierta y tiene una canción**, sonando o en pausa. Si están cerradas, el espacio queda vacío y no se dibuja nada (lo confirmó el usuario).
- **Si las dos tienen canción:** se muestra la que suena. Si las dos están en pausa, la última que sonó. Si se cierra la que se muestra, aparece la otra si tiene canción.
- **TermIA nunca abre Spotify ni YouTube Music por su cuenta.** Hablarle a Spotify con AppleScript lo abre si está cerrado, así que antes de cada consulta se revisa si está corriendo, con una forma que no lo abre.

## Enfoques

- **A) Solo Spotify, con su control oficial (AppleScript).** Es estable, pero YouTube Music no aparece. Se descartó.
- **B) Todo por el "Ahora suena" de macOS**, con un adaptador que sortea el bloqueo de Apple. Un solo camino cubre todo, pero Spotify, que es lo que más se usa, dependería de un camino frágil. Se descartó.
- **C) Spotify por AppleScript y YouTube Music por el "Ahora suena" (elegido por el usuario).** Si una actualización de macOS rompe el camino frágil, solo se pierde YouTube Music.

## Spotify (AppleScript)

- **Cómo se le habla:**
  - con `/usr/bin/osascript`, mediante `execFile` sin shell, con guiones fijos y un tiempo límite de 3 s por llamada;
  - el único dato que entra a un guion es la posición para mover la canción: un número validado entre 0 y la duración.
- **Qué se lee:** el estado (sonando o en pausa), el nombre, el artista, la duración y la posición. El diccionario de Spotify (`Spotify.sdef`) dice que la duración va en segundos, pero hay que comprobar la unidad con la app real.
- **Qué se manda:** `playpause`, `next track`, `previous track` y `set player position`. Esta última se puede escribir: se comprobó en el diccionario.
- **Cada cuánto se consulta:** AppleScript no avisa los cambios, así que hay que preguntar.
  - Mientras Spotify está corriendo: cada 1 s si suena y cada 5 s si está en pausa.
  - Para notar que se abrió: cada 5 s.
  - Entre consultas, la interfaz avanza el tiempo por su cuenta.
- **Permiso de macOS:** la primera vez, macOS pregunta «TermIA quiere controlar Spotify».
  - Hace falta `NSAppleEventsUsageDescription` en el `Info.plist` (`mac.extendInfo` en `electron-builder.yml`), con un texto en español.
  - Costo conocido: con la firma ad-hoc actual, es probable que macOS vuelva a preguntar después de cada `npm run instalar`.
  - Si el permiso se niega (error -1743 de AppleScript), se muestra un texto discreto, «Spotify sin permiso», que abre Ajustes del Sistema › Privacidad y seguridad › Automatización.
  - Después de una negativa, TermIA deja de consultar a Spotify. Vuelve a intentarlo una sola vez cuando la ventana de TermIA recupera el foco después de ese clic, es decir, al volver de Ajustes (decisión de Claude).

## YouTube Music (el "Ahora suena" de macOS)

- **Adaptador:**
  - Es [`ungive/mediaremote-adapter`](https://github.com/ungive/mediaremote-adapter), con licencia BSD de 3 cláusulas, fijo en el commit `9e9dcbe` (2026-11-27).
  - Desde macOS 15.4, solo los procesos firmados por Apple pueden leer el "Ahora suena". El adaptador lo lee a través de `/usr/bin/perl`, que carga un framework pequeño.
  - Su código fuente se guarda en el repo (`vendor/mediaremote-adapter/`, con su `LICENSE`), en vez de bajarlo al compilar.
  - Ya se revisó: no usa la red. El único proceso que lanza es su cliente de prueba, y solo con el comando `test`.
- **Compilación y empaquetado:**
  - El framework se compila al construir TermIA, con firma ad-hoc.
  - Va en `extraResources`, fuera del asar, porque `perl` tiene que cargarlo desde un archivo normal.
  - Hoy se compila con `cmake` (de Homebrew). Quien lo construya decide si sigue con `cmake` o pasa a un script con `clang`, para no depender de Homebrew.
  - **Dónde se compila** (decisión de Claude):
    - un script del repo lo compila como parte de `npm run build`, con la salida en `resources/mediaremote/` (ignorada por git);
    - si nada cambió, no se recompila;
    - va en `extraResources` en las dos configuraciones, `electron-builder.yml` y `electron-builder.test.yml`, así que también llega a la variante de prueba (`release-test/`) y lo cubren las pruebas empaquetadas.
- **Probado en esta Mac (macOS 26.5.2), con YouTube Music sonando:**
  - lee la canción, el artista, la duración y el tiempo;
  - mueve la posición (`seek`, en microsegundos);
  - pausa y reanuda (`send 2`), y pasa a la siguiente (`send 4`) y a la anterior (`send 5`).
  - Con un video en pausa, en cambio, `seek` no tuvo efecto.
  - En macOS 26.2, el `seek` del adaptador original dejó de funcionar por un tiempo.
- **En marcha:**
  - Un solo proceso de larga vida: `/usr/bin/perl <script> <framework> stream --no-artwork --micros`, lanzado sin shell.
  - Avisa cada cambio en líneas JSON (por defecto, solo lo que cambió) y TermIA se queda con lo de YouTube Music.
  - Del `stream` solo se usan los eventos de YouTube Music. Los de cualquier otra app, Spotify incluido, solo sirven para saber que el "Ahora suena" ya no es YouTube Music (decisión de Claude).
  - **Cuando otra app tiene el "Ahora suena"** (decisión de Claude):
    - YouTube Music se lee con `get --bundle-id=<id>` cada 5 s, con tiempo límite.
    - Una lista vacía significa que YouTube Music no tiene canción (cerrada o sin reproducir), y entonces no se muestra.
    - Se probó en esta Mac el 2026-12-02: con YouTube Music cerrada y Spotify abierto, la lista de YouTube Music vino vacía y la de Spotify traía una entrada.
  - Al cerrar TermIA, el proceso se termina.
- **Regla de seguridad clave:** `send` y `seek` actúan sobre la app que macOS tiene como "Ahora suena", no sobre una app elegida. Por eso TermIA **nunca manda un comando de YouTube Music si esa app no es YouTube Music en ese momento**. Así se evita pausar un video o un Meet por error.
  - Caso real (2026-12-02): en la prueba, un `seek` pensado para YouTube Music fue a parar a un tráiler en pausa de una pestaña de Chrome.
  - **Cómo se comprueba** (decisión de Claude): el último estado del `stream` no basta, porque llega con un pequeño retraso.
    - Justo antes de cada comando se hace un `get`, con un tiempo límite de 1,5 s. El comando solo se manda si ese `get` confirma que el "Ahora suena" es YouTube Music.
    - Los comandos salen de clics, así que esa consulta extra no se nota.
  - **Si el "Ahora suena" es otra app** (decisión de Claude): YouTube Music se sigue mostrando si tiene canción, pero sus botones y su barra quedan desactivados. Al pasar el mouse se explica: «Otra app tiene el audio de macOS. Dale play en YouTube Music para volver a controlarla desde aquí».
- **Mover la posición con YouTube Music en pausa** está sin comprobar: con un video de Chrome en pausa, `seek` no tuvo efecto.
  - Lo primero que hace quien construya es probarlo con YouTube Music en pausa.
  - Si no funciona, mientras está en pausa la barra solo muestra el tiempo, sin aceptar clics ni arrastre, y al pasar el mouse dice «Dale play para mover la canción» (decisión de Claude).
  - Nunca se reanuda la música por su cuenta para poder moverla.
- **Si el adaptador falla** (su `test` no da 0, el proceso muere varias veces seguidas o una actualización de macOS lo rompe):
  - YouTube Music simplemente no aparece, y Spotify sigue igual;
  - el error queda en el registro del proceso principal;
  - los reinicios tienen espera creciente y un tope.

## Restricciones

- macOS en Apple Silicon. TermIA tiene firma ad-hoc y fuses que impiden correrla como Node, así que el adaptador va en un proceso aparte (`/usr/bin/perl`), nunca dentro de TermIA.
- Toda llamada a un programa externo tiene tiempo límite y se hace sin shell, con argumentos fijos. Es una lección del proyecto: un proceso colgado nunca debe colgar TermIA.
- Lo que llega de la interfaz se valida en el proceso principal, como en el resto del IPC (`src/main/validate.ts`):
  - comandos de una lista fija;
  - posición numérica dentro de la duración.
- Todo el texto visible está en español.
- Los archivos publicados no llevan datos personales.

## Pruebas

- **Unitarias:**
  - leer las líneas JSON del adaptador y la salida de `osascript`;
  - elegir qué app se muestra (las reglas de «Cuándo aparece»);
  - dar formato a los tiempos;
  - validar `seek`;
  - no mandar comandos de YouTube Music si el "Ahora suena" es otra app.
- **Del servicio del proceso principal:** con un `osascript` y un adaptador falsos, siguiendo el patrón de variables `TERMIA_*` de `src/main/testOverrides.ts`, que la app instalada ignora.
- **De punta a punta,** con fuentes falsas:
  - aparece con una canción y no aparece sin ninguna;
  - cada botón manda su comando;
  - un clic en la barra salta a la posición proporcional, y arrastrar salta al soltar;
  - el nombre se desplaza solo si no cabe, y nunca con «Reducir movimiento»;
  - en una ventana de 720 px se esconde en el orden fijado.
- **De integración, en esta Mac:** el `test` del adaptador compilado da 0.
- **Empaquetada:** el framework está dentro de la app y su `test` da 0 desde la ruta empaquetada.

## Fuera de alcance

- Carátula, volumen, aleatorio y repetir.
- Otras apps: Apple Music, pestañas de YouTube, Safari, y YouTube Music instalado desde otros navegadores.
- La música en el ícono de la barra de menú de macOS.
- Una firma estable para que macOS no vuelva a pedir el permiso de Spotify en cada instalación.

## Lo que queda para quien construye

- Los anchos exactos, siempre que el bloque sea compacto. La franja del nombre ronda los 120 px.
- La velocidad del desplazamiento del nombre y la pausa al inicio de cada vuelta.
- Los intervalos finos de consulta de Spotify y el `--debounce` del adaptador.
- Los nombres de archivos y componentes, siguiendo los patrones del proyecto: un servicio en `src/main/` con su registro en `ipc.ts` y un componente en la barra superior.
