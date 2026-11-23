# Panel de herramientas: explorador con editor y búsqueda global

Fecha: 2026-11-22.

## Por qué

El usuario trabaja con varias consolas, muchas con Claude Code, y quiere ver y retocar los archivos del proyecto sin salir de TermIA. Mostró el panel de herramientas de otra terminal y pidió emularlo: un botón en la barra superior que abre un panel con un **explorador del proyecto** y una **búsqueda global**. De ese panel descartó dos pestañas, las conversaciones del agente y la nube de comandos compartidos.

Al tocar un archivo eligió **editarlo ahí mismo** (no solo verlo ni abrirlo en otro editor).

## Enfoques considerados

**Qué pasa al tocar un archivo** (lo eligió el usuario):
- abrirlo en el editor externo: lo mínimo, pero saca al usuario de TermIA;
- verlo dentro de TermIA, solo lectura y con colores: intermedio;
- **editarlo dentro de TermIA (elegido)**: lo más trabajo, porque es construir un editor pequeño con guardado, conflictos y recarga.

**Motor de la búsqueda** (lo eligió el usuario, opción 1):
- **ripgrep incluido en la app (elegido)**: igual dentro y fuera de un repo, respeta `.gitignore`, sus expresiones regulares se comportan como las de JavaScript y es muy rápido. Cuesta un binario de unos 5 MB dentro de la app;
- `git grep`: sin dependencias nuevas, pero solo dentro de repos y con expresiones regulares POSIX, que dan resultados distintos a los del editor;
- búsqueda escrita en Node: sin binarios, pero lenta en proyectos grandes y con `.gitignore` reimplementado a mano.

**Editor** (decisión de Claude):
- **CodeMirror 6 (elegido)**: liviano, por módulos, no necesita `eval` ni workers y funciona con la política de seguridad actual de la ventana;
- Monaco (el de VS Code): unas diez veces más pesado y obliga a aflojar esa política para sus workers;
- un `textarea` con colores encima: no da deshacer, búsqueda ni selecciones múltiples sin reescribir medio editor.

## Qué hace

```
┌ ⊟ 🛠  TermIA ──────────────────────────────────────────────────────────┐
│ ▣ │ CONSOLAS     │ [▤][⌕]                ✕ │ ✳ Prueba │ README.md ● ✕ │  │
│ ▢ │ ✳ Prueba     │ ▾ termia                 │  1  # TermIA                 │
│ ▢ │ >_ zsh       │   ▸ .git                 │  2                           │
│   │              │   ▸ docs                 │  3  Terminal personal…       │
│   │              │   ▸ node_modules         │                              │
│   │              │     README.md            │                              │
│   │              │     package.json         │                              │
└───┴──────────────┴──────────────────────────┴──────────────────────────────┘
```

### Panel

- En la barra superior, a la derecha del botón de la barra lateral, un botón de herramientas lo abre y lo cierra. ⌥⌘B hace lo mismo, y el panel también tiene su ✕.
- Va entre la barra lateral y la consola, con su propio borde arrastrable, igual que la barra lateral: entre 240 y 640 px, inicial 320, se recuerda, flechas del teclado y doble clic para volver al inicial. La consola conserva siempre al menos 360 px; si no caben ambos paneles, cede primero el de herramientas hasta su mínimo.
- Tiene dos pestañas con ícono, arriba: **Explorador** y **Búsqueda**. Recuerda cuál quedó abierta.
- Muestra el **proyecto de la pestaña activa**:
  - si la pestaña activa es una consola, la raíz de su proyecto git, o su carpeta actual si no está en un repo;
  - si es un editor, el proyecto de ese archivo.
  Cuando la pestaña activa cambia de proyecto, el panel cambia con ella. Un `cd` dentro del mismo repo no lo cambia, porque la raíz es la del repo. Si la consola no tiene carpeta conocida todavía, el panel lo dice.
- **Carpetas demasiado amplias.** Si la raíz sería `/`, la carpeta personal (`~`), una carpeta que contiene a la personal o algo dentro de `~/Library`, el panel no la abre: dice "Abre una consola dentro de una carpeta de proyecto" y no lista ni busca nada. Así no recorre todo el home, no dispara los permisos de privacidad de macOS (Escritorio, Documentos, Descargas…) y no se edita por accidente algo como `~/.ssh`. Una carpeta normal dentro del home que no es repo (por ejemplo, la que junta todos los proyectos) sí se abre.
- **Estado por proyecto.** Lo desplegado del árbol se recuerda por raíz mientras TermIA está abierta: al volver a un proyecto, se ve como se dejó. El texto de la búsqueda y sus interruptores se mantienen al cambiar de proyecto, y la búsqueda se repite en el proyecto nuevo.

### Explorador

- La raíz es una fila con el nombre del proyecto, plegable. Debajo, carpetas y archivos, que se cargan **al desplegar** cada carpeta (nada se lee de antemano: `node_modules` no cuesta nada hasta que se abre).
- Orden: carpetas primero, después archivos, cada grupo alfabético sin distinguir mayúsculas. Se muestran también los ocultos (`.git`, `.claude`…).
- Lo que git ignora va en **cursiva y más tenue**, como en la captura. Fuera de un repo no se marca nada.
- Íconos por tipo: carpeta (abierta o cerrada), TypeScript/JavaScript, JSON, Markdown y genérico.
- El árbol se mantiene al día solo: si Claude o la consola crean, borran o renombran algo dentro de una carpeta desplegada, aparece o desaparece en menos de un segundo, sin perder lo desplegado ni la posición.
- El archivo de la pestaña de editor activa queda resaltado en el árbol.
- Un clic en un archivo lo abre en el editor (o activa su pestaña si ya está abierto).
- Menú con clic derecho sobre una fila: **Copiar ruta**, **Copiar ruta relativa**, **Mostrar en Finder** y **Escribir la ruta en la consola** (la escribe citada en la última consola activa, sin Enter).
- Teclado: flechas para moverse, → y ← despliegan y pliegan, Enter abre.

### Editor

- Un archivo se abre en una **pestaña de editor** en la misma tira que las consolas, a la derecha de la pestaña activa. La pestaña muestra un ícono de archivo y el nombre; al pasar el mouse, la ruta relativa al proyecto. Lleva el color del proyecto, como las consolas.
- El editor es **CodeMirror 6** con: números de línea, colores de sintaxis según la extensión (TypeScript/TSX, JavaScript/JSX, JSON, Markdown, CSS, HTML, Python, YAML y shell; el resto, texto plano), resaltado de paréntesis, varias selecciones, buscar y reemplazar dentro del archivo (⌘F) e ir a una línea. Tema oscuro con los colores de TermIA y la misma fuente monoespaciada que la consola.
- **Guardar:** ⌘S. Un punto en la pestaña marca los cambios sin guardar.
- **Cambiar de pestaña no pierde nada:** al volver a un editor siguen el cursor, la selección, el desplazamiento y el historial de deshacer.
- **Un editor sigue vivo aunque se cierren las consolas de su proyecto:** la raíz de un archivo abierto queda permitida mientras su pestaña esté abierta, así que puede seguir guardando y recargándose.
- **Deshacer y rehacer** (⌘Z, ⇧⌘Z) funcionan dentro del editor, también desde el menú Editar.
- **Cambios desde fuera** (Claude, la consola u otro programa):
  - si la pestaña no tiene cambios sin guardar, se recarga sola, conservando el cursor y el desplazamiento lo más cerca posible;
  - si los tiene, aparece un aviso sobre el editor: "Este archivo cambió en el disco." con **Recargar** (descarta lo tuyo) y **Mantener el mío** (el próximo ⌘S guarda tu versión);
  - si el archivo se borra, el aviso lo dice; ⌘S lo vuelve a crear.
- **Al guardar**, si el archivo cambió en el disco desde la última vez que se leyó o guardó (y el aviso no se resolvió con "Mantener el mío"), no se pisa: aparece el mismo aviso.
- **Cerrar** una pestaña con cambios sin guardar pide confirmación (**Guardar**, **No guardar**, **Cancelar**). Cerrar la ventana o salir de TermIA con editores sin guardar también pregunta, sumándose a la confirmación de comandos en curso.
- **No se abren para editar:**
  - archivos de más de 2 MB;
  - binarios (con un byte nulo en los primeros 8 KB) o que no sean UTF-8 válido;
  - los que existen pero no se pueden leer (sin permiso, por ejemplo): "No se pudo leer el archivo."
  En su lugar, la pestaña explica por qué y ofrece **Mostrar en Finder**.
- Un archivo de solo lectura se abre, pero ⌘S no lo reemplaza: la franja del editor dice "El archivo es de solo lectura."
- El archivo se guarda como estaba: mismos finales de línea (LF o CRLF, según cómo venía; si venían mezclados, al editar se unifican con el de la mayoría y un empate usa LF), mismo salto de línea final (o su ausencia), mismos permisos.

### Búsqueda global

- Un campo "Buscar en los archivos" con dos interruptores: **Aa** (distinguir mayúsculas; apagado no distingue) y **.\*** (expresión regular; apagado busca el texto literal).
- Busca mientras se escribe (con una pausa breve) en todo el proyecto del panel. Cada búsqueda nueva cancela la anterior.
- Usa **ripgrep**: respeta `.gitignore` solo dentro de un repo git (fuera de uno no hay nada que respetar, igual que la cursiva del explorador), incluye archivos ocultos, salta `.git`, binarios y archivos de más de 2 MB.
- Resultados agrupados por archivo (ruta relativa, cantidad de coincidencias, plegable). Cada coincidencia muestra su número de línea y la línea con lo encontrado resaltado. Las líneas muy largas se recortan alrededor de la coincidencia. Una línea cuyo resultado de ripgrep pasa de 1 MB (una línea minificada, por ejemplo; el JSON suma unos 60 bytes por coincidencia) no se procesa: no se muestra y se avisa. Un clic en una coincidencia abre la suya, no la primera de la línea. Mientras busca se muestra «Buscando…».
- Un clic en una coincidencia abre el archivo en el editor con esa coincidencia seleccionada y a la vista.
- Tope: 2000 coincidencias. Si hay más, se dice "Se muestran las primeras 2000". La salida de ripgrep que se procesa también tiene tope, 32 MB (lo descartado solo se recorre): pasado eso se corta y el aviso dice cuántas coincidencias se muestran. Si la búsqueda tarda más de 20 s, se corta y se dice.
- Una expresión regular inválida se avisa bajo el campo, sin buscar.
- ⇧⌘F abre el panel en Búsqueda con el foco en el campo (y el texto seleccionado del editor, si hay, como búsqueda).

### Pestañas: consolas y editores juntos

- ⌘W cierra la pestaña activa, sea consola o editor. ⌘1…⌘9 y ⇧⌘[ / ⇧⌘] recorren todas las pestañas en su orden. Las acciones propias de TermIA en el menú (cerrar, ir a, guardar, limpiar…) se deciden por la pestaña activa; las nativas (copiar, pegar, cortar, deshacer, rehacer, seleccionar todo) siguen siendo roles del sistema y actúan sobre lo que tiene el foco, así que en la consola siguen funcionando exactamente como hoy.
- Con un editor activo, la barra de estado muestra la ruta relativa del archivo y la línea y columna del cursor, en vez de la información de git de la consola. "Explicar el último error" se apaga.
- Un editor activo cuenta como "no estar mirando ninguna consola": los avisos de Claude Code se comportan como si el usuario estuviera en otra pestaña.

## Reglas

- **Solo dentro del proyecto.** El proceso principal lee, lista, vigila y escribe únicamente dentro de una raíz permitida. Son permitidas la carpeta o el proyecto de una consola abierta y la raíz de cada editor abierto, nunca una carpeta demasiado amplia (ver Panel). El proceso principal comprueba él mismo la raíz contra las consolas que conoce; no le cree a la interfaz. Las rutas se resuelven con `realpath`: un enlace simbólico que apunte fuera de la raíz no se sigue para leer ni para escribir (se muestra en el árbol, marcado como enlace, sin abrirse).
- **Guardar es atómico y sin pisar.** Se escribe en un temporal en la misma carpeta (`.termia-<aleatorio>.tmp`, un nombre corto para que un nombre largo no pase del límite), se sincroniza con el disco y se renombra, conservando los permisos y, si se puede, el dueño y el grupo; antes se comprueba que el archivo en disco sea el mismo que se leyó (tamaño, fecha de modificación y un hash del contenido, calculado por partes). Un archivo sin permiso de escritura no se reemplaza. La única excepción a lo atómico son los archivos con enlaces duros (la regla siguiente).
- **Un archivo con enlaces duros se escribe en su lugar.** Un enlace duro es el mismo archivo con otro nombre: renombrar un temporal encima lo separaría de sus otros nombres, así que un archivo con más de un enlace se escribe sobre sí mismo, como hace vim. La consecuencia es la esperada: los otros nombres del mismo archivo ven el cambio. Antes de escribir se vuelve a comprobar el hash sobre el archivo ya abierto. No es atómico, y para acotarlo: si el contenido crece, primero se escribe y se sincroniza la parte que va después del final actual, así un disco lleno falla antes de pisar un byte de lo que había (y el archivo vuelve a su tamaño); recién entonces se pisa lo que ya ocupaba y, si el contenido se achica, se corta al final. Agrandarlo antes con `ftruncate` no serviría: en APFS el archivo crece sin reservar bloques.
- **ripgrep sin shell.** Se lanza con argumentos (nunca una línea de shell), con la búsqueda pasada con `-e` y la raíz después de `--`, con el entorno limpio de las herramientas, con límite de tiempo y de salida, y se mata al cancelar o al cerrar TermIA. Se usa su salida `--json`.
- **ripgrep viene con TermIA**, fijado a una versión exacta (`@vscode/ripgrep` 1.18.0, el que usa VS Code; desde la 1.18 no tiene `postinstall` ni descarga nada: el binario viene en un paquete por plataforma, una dependencia opcional que `npm install` elige según el sistema y que el lockfile fija en la misma versión; en una Mac con Apple Silicon, `@vscode/ripgrep-darwin-arm64`). El binario va fuera del asar (`asarUnpack: node_modules/@vscode/ripgrep-*/**`, el paquete por plataforma que trae el binario desde la 1.18) y se firma con la app. El módulo JS de `@vscode/ripgrep` se queda dentro del asar: la prueba empaquetada comprobó que se carga desde ahí y devuelve la ruta que `bundledRgPath()` traduce a `app.asar.unpacked`. electron-builder desempaqueta además por sí solo los ejecutables, así que la regla explícita documenta y garantiza lo que ya hace. Una prueba sobre la app empaquetada comprueba que la búsqueda funciona con la firma ad hoc. Si falta o no arranca, la búsqueda dice "No se encontró ripgrep" y el resto del panel sigue funcionando.
- **CodeMirror y la política de seguridad.** La ventana ya permite estilos en línea (`style-src 'self' 'unsafe-inline'`), que es lo que CodeMirror necesita; `script-src` sigue siendo `'self'`, sin `eval`. La política no se cambia.
- **El contenido de los archivos nunca se interpreta como HTML**: el editor y los resultados lo muestran como texto.
- **Vigilancia barata.** Se vigila con `fs.watch` solo lo que se ve: las carpetas desplegadas del proyecto del panel y los archivos abiertos en editores. Al cambiar de proyecto o cerrar, se suelta, por tandas, para que cerrar cientos de carpetas no frene el proceso principal. Los eventos se agrupan (alrededor de 150 ms) antes de releer. Ante cualquier evento de una carpeta, con o sin nombre de archivo, se vuelve a listar esa carpeta entera. Un archivo abierto se relee y solo cuenta como cambiado si su hash es distinto del último leído o guardado (así guardar desde TermIA no dispara su propia recarga). Solo cuenta como borrado si ya no está (`ENOENT` o `ENOTDIR`): si existe pero no se puede leer (perdió el permiso, por ejemplo), no se avisa nada, porque decir que ya no existe sería falso.
- **Todo en español**, con ortografía completa: botones, avisos, menús y atajos en el menú de la app (`Ver → Panel de herramientas`, `Archivo → Guardar`).
- **Las pruebas** no tocan carpetas del usuario: usan directorios temporales.

## Lo que no va (por ahora)

- Las pestañas de conversaciones del agente y de comandos compartidos que tenía el panel original.
- Crear, renombrar, mover o borrar archivos desde el explorador (se hace desde la consola o con Claude).
- Reemplazar en todos los archivos, búsqueda en varias raíces a la vez, autocompletado o diagnósticos del lenguaje, vista previa de imágenes o de Markdown, editores divididos.
- Marcas de estado de git en el árbol (modificado, nuevo).
- Reabrir al arrancar los editores que quedaron abiertos (TermIA tampoco restaura las consolas).

## Lo que sería un fracaso aunque funcione

- Perder cambios del usuario o de Claude en silencio, por guardar encima o por recargar encima.
- Que el panel o la búsqueda frenen las consolas en un proyecto grande.
- Que el editor se quede con atajos que la consola necesita cuando la que está activa es una consola.
- Leer o escribir fuera del proyecto.

## Lo que queda a criterio de quien construye

- Cómo se modela en el store la mezcla de pestañas de consola y de editor, siempre que se cumpla lo de arriba y lo existente (consolas, avisos, explicar, secretos) siga funcionando igual.
- La forma exacta de los íconos y los colores de sintaxis, dentro de la paleta de TermIA.
- Cómo se decide qué está ignorado por git (por ejemplo, `git check-ignore` sobre lo listado de cada carpeta desplegada).
- Los textos de los avisos que este documento no fija, en el tono de los existentes.
