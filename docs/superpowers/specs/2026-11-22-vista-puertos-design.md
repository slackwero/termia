# Vista Puertos por casos de uso: diseño

Fecha: 2026-11-22. Reemplaza la vista Puertos de `2026-11-22-funciones-pendientes-design.md`.

## Por qué

La primera versión listaba todos los puertos que escuchan en la Mac, cada uno con cuatro botones (Abrir, Copiar URL, Terminar y Abrir en el router), y dejaba las reglas del router al final, detrás de un botón. Al probarla:

- lo que más interesa (qué está expuesto a internet) quedaba enterrado bajo trece puertos;
- Abrir y Copiar URL solo sirven si el puerto es un servidor web: en una base de datos o en adb no hacen nada;
- "Abrir en el router" aparecía junto a servicios de macOS, cuando exponer un puerto es una decisión deliberada del usuario;
- **Terminar en un puerto de Docker mataba el backend de Docker Desktop**, que es quien escucha por los contenedores: se caían todos de golpe.

## Casos de uso y acciones

| Caso | Acción |
|---|---|
| "El puerto ya está en uso": ver quién lo tiene y liberarlo | Terminar (proceso) o Detener (contenedor de Docker) |
| Saber qué está expuesto a internet | Reglas del router, con la hora de la lectura y Volver a leer |
| Mostrar algo de la Mac fuera de casa o recibir un webhook | Abrir un puerto: el usuario escribe el número, confirma y recibe la URL pública con Copiar |
| Terminó la demo | Cerrar la regla |
| Saber qué de lo propio se ve en la red local | Etiqueta "visible en tu red", sin acción |

Se quitan Abrir, Copiar URL (de `localhost`), "Abrir en el router" por fila y el Actualizar general (la lista local ya se refresca cada 5 s).

## Diseño

Tres secciones, en este orden:

```
PUERTOS
▾ Router · leídas hace 2 min                 [Volver a leer]
  45333 → 192.0.2.90:4567  SISTEMA_X  otro equipo  🔒
  5173  → esta Mac  dev-5173  ✓ escucha          [Cerrar]
  Abrir un puerto: [_____] [Abrir]

▾ Tuyos
  3307  db · mysql:8.0       ⚠ visible en tu red  [Detener]
  5173  termia · npm run dev   solo esta Mac      [Terminar]

▸ Apps (7)    adb · Google Drive · Warp · Claude Code ×4
▸ macOS (3)   Receptor AirPlay ×2 · Continuidad
```

### Router (solo si `puertos.reenvio` está configurado)

- Se lee una sola vez, al abrir la vista por primera vez en la sesión de la app: cada lectura tarda varios segundos y entra al router. El proceso principal guarda la última lectura y su hora; al volver a la vista se muestra esa, con "leídas hace N min" y el botón **Volver a leer**.
- Cada regla dice si apunta a **esta Mac** (la IP de destino es una de las IPv4 de la Mac) o a **otro equipo**.
- En las reglas hacia esta Mac, TermIA cruza el puerto interno con la lista local: "✓ escucha", "escucha solo en esta Mac: el router no le llega" o "nada escucha en N".
- Las protegidas llevan candado y nunca tienen Cerrar. Las demás de un solo puerto tienen **Cerrar**, con confirmación.
- **Abrir un puerto:** un campo numérico (1 a 65535) y el botón Abrir. La confirmación dice qué escucha hoy en ese puerto, o que nada escucha, o que escucha solo en esta Mac. Si una regla protegida del último listado cubre el puerto, se avisa antes de confirmar (y el proceso principal lo sigue impidiendo). Tras abrir se muestra la salida del comando y, si trae una URL `http(s)://`, un botón **Copiar URL**; la salida de la última acción (y su error) se guarda en el proceso principal junto con la última lectura, así sigue ahí al volver a la vista, y se limpia con la siguiente lectura. Una lectura pedida mientras otra espera o corre se une a ella. La leyenda «Reglas leídas hace…» solo sale si la lectura trajo reglas.
- Si la lectura falla, se muestra el error del comando tal cual.

### Clasificación de los puertos locales

El proceso principal clasifica cada puerto, en este orden:

1. **Tuyos, consola:** desciende de la shell de una consola de TermIA. Se muestra el nombre de la consola; un clic la activa.
2. **Tuyos, Docker:** el proceso es el backend de Docker y `docker ps` publica ese puerto del host. Se muestra el contenedor y su imagen. Si `docker ps` falla, el puerto va a Apps como "Docker" y sin acción.
3. **Apps, Claude Code:** el ejecutable es `claude` o vive bajo `claude/versions/`.
4. **Tuyos, terminal:** el proceso tiene una terminal de control (lo lanzaste desde cualquier terminal).
5. **macOS:** el ejecutable vive en `/System/`, `/usr/libexec/`, `/usr/sbin/` o `/sbin/`. Se muestra un nombre legible para los conocidos (ControlCenter es el Receptor AirPlay; rapportd, Continuidad).
6. **Apps:** el resto. Si el ejecutable está dentro de un `.app`, se muestra el nombre de la app.

`docker ps` solo se consulta si algún puerto lo escucha el backend de Docker.

### Acciones por sección

| Sección | Acción |
|---|---|
| Tuyos (consola o terminal) | Terminar, con confirmación |
| Tuyos (Docker) | Detener el contenedor (`docker stop`), con confirmación |
| Apps | Terminar, con confirmación |
| Apps: Docker sin identificar | ninguna |
| macOS | ninguna |

El proceso principal aplica estas reglas: solo termina un PID del último listado que tenga Terminar, y la interfaz manda también el puerto: antes de la señal se vuelve a leer `lsof` y el PID, el puerto y el nombre del proceso deben seguir coincidiendo (el sistema reutiliza los PID). Solo detiene contenedores del último listado, con el nombre propio que devuelve `docker ps` (sin alias de `--link`). El backend de Docker se evalúa antes que la consola: nunca se termina. Qué puerto cubre cada regla del router se define una sola vez, en `src/shared/routerCoverage.ts`, y lo usan la interfaz y el proceso principal. `docker ps` corre cada 5 s, junto con `lsof`, mientras algún puerto lo escuche el backend de Docker.

### Presentación

- Router y Tuyos abiertos; Apps y macOS plegados, con el total y un resumen de nombres.
- Etiqueta de alcance: "visible en tu red" (ámbar) para todas las interfaces, "solo esta Mac" para localhost, la dirección en otro caso.
- Filas de una o dos líneas, con un solo botón a la derecha.

## Enfoques considerados

- **Abrir en el router por fila (lo que había):** se descarta. Exponer un puerto es una decisión deliberada; el botón quedaba al lado de servicios de macOS y no ayudaba a decidir.
- **Campo "Abrir un puerto" en la sección Router (elegido):** coincide con cómo el usuario piensa la acción ("se lo tengo que decir yo") y con el comando de reenvío, que recibe el puerto. TermIA aporta el cruce con la lista local.
- **Leer el router en cada refresco:** se descarta. Tarda varios segundos y entra al router, que puede admitir una sola sesión de administración.

## Fuera de alcance

- Puertos UDP y conexiones establecidas.
- Comprobar desde internet si una regla responde (el comando de apertura ya lo informa en su salida).
- Relé TCP para servicios que escuchan solo en localhost.

## Pruebas

- Unitarias: clasificación, lectura de `docker ps`, reglas hacia esta Mac, restricciones de Terminar y Detener, caché de la lectura del router.
- De punta a punta: secciones, campo Abrir un puerto con su confirmación, Cerrar, y Docker con un `docker` falso (`TERMIA_DOCKER_BIN`). Las pruebas nunca llaman a Docker ni al router reales.
