# GitLab: lo que se mueve en tus consolas

Diseño del 2026-12-03. Las decisiones del usuario se marcan como tales. El resto son propuestas de Claude, que el usuario aprueba al aprobar este documento.

## Para qué

Hoy la vista GitLab muestra «Mis merge requests abiertos» de todo gitlab.com, del más reciente al más viejo. Al usuario no le sirve: «no me interesa mucho ver mis MRs abiertos a menos que estén relacionados con algo que esté haciendo en alguna consola abierta». En la práctica salen decenas de MRs mezclados: los de hace minutos junto a otros de hace un mes.

Cómo trabaja con GitLab, visto en sus consolas el 2026-12-03:

- **Casi todo pasa por Claude Code dentro de una consola.** Claude crea los MRs, los acepta y revisa los pipelines; el usuario no abre GitLab, le pregunta a Claude «¿cómo va el pipeline?».
- **Su flujo de entrega es por promociones:** commits en `dev`, y MRs `dev → intg` e `intg → master`. Lo que importa después de aceptar un MR es el pipeline que corre en la rama destino.
- **Su consola principal está en un repo «centro de control» que no tiene código.** Los MRs viven en repos vecinos, clonados en otra carpeta. Si «relacionado con la consola» fuera solo el repo de la carpeta de la consola, esa consola no mostraría nada.

La sección pasa a responder lo que hoy el usuario le pregunta a Claude: qué está corriendo, qué falló y por qué, y si un MR está listo.

## Decisiones del usuario

- **Alternativa A: «Lo que se mueve en tus consolas».** Se descartaron un monitor de pipelines sin relación con las consolas (B), un tablero de promociones `dev → intg → master` (C, quizá más adelante como otra sección) y la bandeja de To-Dos de GitLab (D).
- **Sumarle los puntos 1 a 4 tomados de la extensión oficial de GitLab para VS Code** (GitLab Workflow), que se revisó el 2026-12-03:
  1. el pipeline y el MR de la rama en la barra de estado;
  2. los jobs del pipeline, con los pipelines hijos desplegables y el log de cada job en una pestaña;
  3. un aviso cuando termina un pipeline;
  4. los hallazgos de seguridad del pipeline por severidad.
- **El punto 5 (reintentar, cancelar o lanzar pipelines) queda fuera.** Exige el permiso `api`, que es de escritura, y TermIA hoy pide solo `read_api`.
- **Qué repos van con cada consola: la opción 3, las dos vías** («haz todos esos features»):
  - la automática como base, con los proyectos que Claude tocó en esa consola;
  - la manual para corregirla: seguir otro repo, o dejar de seguir uno.

De la extensión de VS Code no se copia su regla de «la rama actual»: allí el pipeline solo aparece si la rama tiene un MR, y un solo proyecto por ventana. TermIA sigue los MRs y pipelines **del repo** y en **todas** las consolas a la vez.

## Qué se ve

### La vista GitLab

```
GITLAB                                   Actualizar
@usuario

EN TUS CONSOLAS
◆ centro-de-control                    (2 consolas)
  api-pagos                                       ×
    !50 intg → master              ⟳ 3/5  build
    master  pipeline #812          ✓ hace 6 min
  api-reportes                                    ×
    !43 intg → master              ✓ listo para merge
  api-cambios                                     ×
    !34 intg → master              ✗ test-unit
        ▸ test-unit  falló        [Ver log] [Explicar]
        Seguridad: 1 crítica · 2 altas
  + Seguir otro repo…

◆ mi-proyecto
  mi-proyecto  (rama feat/x)
    feat/x  pipeline #77           ⟳ 2/4  test
```

- **Un grupo por carpeta de consola abierta.** Si varias consolas comparten carpeta, van en un solo grupo, que indica cuántas son. El grupo lleva el color del proyecto, como en Consolas. Primero va el grupo de la consola activa; los demás, en el orden de las pestañas.
- **Dentro de cada grupo, un bloque por repo seguido.** Primero el repo de la carpeta de la consola, si está en gitlab.com. Después los automáticos y los manuales, del más recientemente activo al menos.
- **Qué aparece de cada repo** (propuesta de Claude):
  - los MRs abiertos del repo de los que el usuario es autor o asignado;
  - el MR de la rama en que está el clon local, aunque sea de otra persona;
  - el último pipeline de cada uno de esos MRs;
  - los pipelines del repo que lanzó el usuario en las últimas 24 horas (filtro `username` de GitLab), incluido el que corre en la rama destino al aceptar un MR, porque aceptarlo lo lanza el usuario;
  - como red por si GitLab atribuye ese pipeline a otro (un trigger, por ejemplo): por cada MR del repo que se aceptó en las últimas 24 horas y del que el usuario es autor, el último pipeline de su rama destino;
  - si nada de eso existe, el último pipeline de la rama del clon local.

  Cada pipeline aparece una sola vez: si es el de un MR, va en la fila del MR.
- **Cada fila de pipeline** muestra el estado con ícono y color (corriendo, pendiente, pasó, falló, cancelado, manual u omitido), cuántos jobs van de cuántos y la etapa que corre, o hace cuánto terminó.
- **El estado de cada MR sale de `detailed_merge_status` de GitLab,** que ya junta conflictos, borrador, pipeline, aprobaciones y discusiones (decisión de Claude tras la revisión). `mergeable` se muestra como «listo para merge». Lo demás va en palabras cortas, como «faltan aprobaciones», «discusiones abiertas», «con conflictos», «pipeline en curso» o «pipeline falló». Así el «listo» nunca promete algo que GitLab no acepta.
- **Al desplegar un pipeline** se ven sus jobs agrupados por etapa. Los pipelines hijos y los que dispara en otros proyectos (los *bridges*) se despliegan dentro, con sus propios jobs.
- **El job que falló** se muestra abierto, con dos botones:
  - **Ver log** abre el log del job en una pestaña de solo lectura del editor de TermIA, que es el mismo de los archivos. Va sin los códigos de color ANSI y con los secretos ocultos, igual que en «Explicar».
  - **Explicar** le pasa el final del log a Claude, con el mismo mecanismo y el mismo panel que «Explicar el último error». La pregunta cambia: es un job de CI que falló, con su nombre, su etapa y el proyecto.
- **Hallazgos de seguridad** en cada pipeline que los tenga:
  - una línea con los conteos por severidad: críticas, altas, medias y bajas (las informativas y desconocidas no se muestran);
  - al desplegarla, la lista: título, severidad, escáner y archivo, con un enlace a GitLab;
  - por omisión, sin las descartadas, como hace GitLab;
  - si GitLab no da los hallazgos de un proyecto (plan sin Ultimate, rol sin permiso o pipeline sin escáneres), la línea no aparece y no se muestra ningún error (decisión de Claude tras la revisión).
- **Tope de repos por grupo:** se muestran los 8 más recientemente activos, y debajo «y N repos más», que al desplegarse muestra el resto (decisión de Claude tras la revisión). Los pipelines hijos y los *bridges* se cargan recién al desplegar su pipeline.
- **Los enlaces** (MR, pipeline, job o hallazgo) abren GitLab en el navegador, como hoy.
- **La × de un repo** lo deja de seguir en ese grupo (con confirmación si es manual; sin confirmación si es automático, porque se puede volver a seguir).
- **«+ Seguir otro repo…»** abre el selector de carpetas, para elegir un clon local de un repo de gitlab.com. También está en el menú ⋮ de cada consola en Consolas: «Seguir repo de GitLab…».
- **Lo que ya no está:** la lista global «Mis merge requests abiertos». La conexión (Conectar, Desconectar, el usuario y Actualizar) sigue igual.

**Estados vacíos:**

- sin consolas en repos de GitLab y sin seguidos: «Ninguna consola abierta trabaja con un repo de GitLab. Abre una consola en un repo, o usa ⋮ › Seguir repo de GitLab… en Consolas.»
- un repo seguido sin MRs ni pipelines recientes: una línea gris «Nada en movimiento».
- sin conexión: lo de hoy (Conectar).

### La barra de estado

Junto a la rama de la consola activa, si el repo de su carpeta está en gitlab.com:

```
 main ↑2  ✓ !43   ·   …
```

- El ícono del último pipeline de esa rama y, si la rama tiene un MR abierto, su referencia corta (`!43`).
- Un clic abre la vista GitLab con ese repo a la vista.
- Si no hay conexión con GitLab, o el repo no está en gitlab.com, no se agrega nada.
- En ventanas angostas, esto se esconde antes que la rama, igual que los atajos del editor.

### El aviso

Cuando termina un pipeline que TermIA vio corriendo o pendiente, llega una notificación de macOS:

```
✗ api-cambios: falló el pipeline de !34
  test-unit · hace un momento
```

- Solo para pipelines que se vieron corriendo o pendientes en esta apertura de TermIA. Nunca para los que ya habían terminado al abrirla. Basta haberlo visto una vez sin terminar.
- Un pipeline que empieza y termina entre dos consultas, sin que TermIA lo vea sin terminar, no avisa. Se acepta esa pérdida porque es rara: con algo corriendo se consulta cada 15 segundos. Con TermIA cerrada no hay avisos, y al volver a abrirla no se avisa lo que terminó mientras tanto (decisión de Claude tras la revisión).
- Un aviso por pipeline: «pasó», «falló» o «se canceló».
- El clic trae TermIA al frente y abre la vista GitLab con ese pipeline desplegado.
- **Interruptor nuevo en Configuración,** sección GitLab: «Avisar cuando termina un pipeline», encendido por omisión. En VS Code viene apagado, pero ahí el aviso no depende de lo que haces en tus consolas: aquí sí, así que se propone encendido.

## Qué repos van con cada consola

### 1. El repo de la carpeta

Si la carpeta de la consola está dentro de un repo git cuyo remote es de gitlab.com, ese repo va siempre. Se usa el remote `origin`; si no existe, el primero que sea de gitlab.com. Es lo mismo que ya lee la barra de estado.

### 2. Automáticos: lo que Claude tocó en esa consola

TermIA ya sabe qué sesión de Claude Code corre en cada consola, por `~/.claude/sessions/<pid>.json` (ver `src/main/restore/sessionFinder.ts`). La conversación de esa sesión está en `~/.claude/projects/<carpeta codificada>/<sesión>.jsonl`, una línea JSON por evento, con su hora (`timestamp`). De ahí se toman **solo las llamadas a herramientas** de las últimas 12 horas, y de ellas:

- **Llamadas a herramientas de GitLab** (servidores MCP cuyo nombre de herramienta contiene `gitlab`, sin importar mayúsculas): los argumentos que nombran un proyecto, como `project_id`, `id`, `project`, `full_path`, `fullPath` o `projectPath`. Pueden traer la ruta del proyecto o su número; el número se resuelve con la API (`GET /projects/:id`) y se guarda en caché. En la sesión real revisada, los tres proyectos que Claude más usó eran justo los de los tres MRs de promoción.
- **Rutas de archivos** que Claude leyó o editó (`file_path` de Read, Edit y Write).
- **Carpetas de comandos de la shell:** `cd <ruta>` y `git -C <ruta>` en las órdenes de Bash.

Cada ruta local se sube hasta la raíz de su repo git y se queda solo si su remote es de gitlab.com. La conversación se lee **solo en local** y solo para sacar esas referencias. Nada de su contenido sale de la Mac. A GitLab solo van las consultas por esos proyectos, con el mismo token que hoy.

Las sesiones de Claude que se cuentan para una consola:

- la sesión que corre hoy en esa consola;
- las anteriores de esa misma consola en esta apertura de TermIA, mientras estén dentro de las 12 horas.

Si Claude cierra, sus repos siguen hasta que pasen las 12 horas desde la última vez que se tocaron.

Cómo se resuelve (decisiones de Claude tras la revisión):

- **Recordar las sesiones:** `sessionFinder.ts` solo ve los procesos de Claude vivos, y el `<pid>.json` de una sesión terminada puede desaparecer. Por eso el proceso principal recuerda en memoria, por consola, cada sesión vista en esta apertura, junto con la ruta de su `.jsonl`. Ese registro se borra al cerrar la consola y no se guarda en disco. Con «Retomar las sesiones de Claude» encendido, la sesión retomada al reabrir TermIA se vuelve a ver viva, así que sus repos vuelven solos.
- **La carpeta de la conversación** se calcula con el `cwd` del archivo de la sesión (la carpeta donde se lanzó Claude), no con la carpeta actual de la consola. Claude Code nombra la carpeta de la conversación por esa ruta, aunque después haga `cd`. Es la misma ruta que ya usa `lookupSessions`, que solo devuelve sesiones con conversación.
- **Números de proyecto:** un número solo se toma de `project_id`. De `id` y de las demás claves solo se toman rutas (con `/`), porque en algunas herramientas `id` es el número de un MR, y resolverlo como proyecto traería uno cualquiera.
- **Qué se guarda en disco:** solo lo que el usuario hace a mano, es decir, los seguidos y los ocultos de `gitlab-seguimiento.json`. Los automáticos viven en memoria: al abrir TermIA se vuelven a sacar de las últimas 12 horas de cada conversación, leyendo solo el final del archivo. También viven en memoria la caché de números de proyecto y hasta dónde se leyó cada `.jsonl`. Las rutas de proyecto que se sacan de una conversación no cuentan como su contenido: el contenido es lo que se pide y se responde, las órdenes y sus salidas, y eso nunca se guarda.
- **El remote de cada repo local:** la barra de estado hoy lee la raíz y la rama, pero no el remote. Un lector aparte, en `src/main/gitlab/`, da la raíz, la rama y el proyecto de gitlab.com de una carpeta, con su propio caché. Así no se toca la lectura de `git status`, que corre en cada prompt.
- **La carpeta de cada consola la sabe el proceso principal** (la shell de cada consola, vía `lsof`, como el explorador). La interfaz no le dice qué carpetas mirar.
- **«Ver log» abre un tipo de pestaña nuevo, de solo lectura,** con el mismo CodeMirror, el mismo tema y ⌘F. No pasa por los archivos: el log no se escribe en disco. Esa pestaña no se guarda al cerrar TermIA.

**Si el formato cambia:** ese archivo de Claude Code no está documentado. Si una actualización lo cambia, la vía automática no encuentra nada y no rompe nada: siguen el repo de la carpeta y los manuales. Las pruebas usan conversaciones de ejemplo inventadas con el formato de hoy (Claude Code 2.1.333 y 2.1.334).

### 3. Manuales

- **Seguir:** con «+ Seguir otro repo…» en la vista o con «Seguir repo de GitLab…» en el ⋮ de la consola, eligiendo un clon local.
- **Dejar de seguir:** con la × del repo. Un automático que se deja de seguir no vuelve a aparecer en ese grupo, aunque Claude lo vuelva a tocar, hasta que se siga a mano.
- **Dónde se guarda:** en `gitlab-seguimiento.json`, en la carpeta de datos de TermIA, por carpeta de consola:
  - los seguidos: ruta del clon y ruta del proyecto en GitLab;
  - los ocultos: la ruta del proyecto en GitLab.
- **Seguidos que dejan de servir:** si el clon de uno ya no existe o deja de ser de gitlab.com, el repo se muestra en gris con «No se encontró el clon», y la × lo quita.

## Metas

- Que la vista muestre solo lo ligado a una consola abierta, y nada más.
- Saber sin preguntarle a Claude qué corre, qué falló y por qué, y si un MR está listo.
- Enterarse de que un pipeline terminó sin estar mirando.
- Que la consola del centro de control muestre los repos vecinos sin configurar nada.

## No metas

- Acciones de escritura: reintentar, cancelar o lanzar pipelines, aceptar o aprobar MRs. Quedan para cuando el usuario decida dar el permiso `api`.
- Revisar MRs dentro del editor, issues, To-Dos, snippets y Duo.
- El tablero de promociones (C).
- GitLab instalado en servidores propios: solo gitlab.com, como hoy.
- Validar `.gitlab-ci.yml` en el editor.

## Lo que la haría un fracaso aunque funcione

- Volver al ruido: que aparezcan repos o MRs que no tienen que ver con lo que se hace en las consolas abiertas.
- Que el contenido de una conversación de Claude salga de la Mac, o termine guardado en algún archivo de TermIA.
- Que TermIA consulte GitLab tanto que choque con sus límites o la sienta lenta.
- Avisos de más: por pipelines viejos o repetidos.

## Restricciones

- **El token** sigue las reglas actuales: solo va a gitlab.com, no sigue redirecciones, y ningún cuerpo de error de GitLab llega a un mensaje.
- **El permiso sigue siendo `read_api`,** que alcanza para REST y GraphQL de lectura. Lo que se necesita, según la documentación de GitLab (Context7, 2026-12-03):
  - REST: jobs de un pipeline (`GET /projects/:id/pipelines/:pipeline_id/jobs`), sus *bridges* (`/bridges`, con `downstream_pipeline`), el log de un job (`GET /projects/:id/jobs/:job_id/trace`), los pipelines de un proyecto filtrados por usuario y fecha, y los MRs de un proyecto;
  - GraphQL: `Pipeline.securityReportSummary` y `Pipeline.securityReportFindings`, que por omisión excluye las descartadas.
  - `MergeRequest.findingReportsComparer` (hallazgos nuevos y corregidos de un MR) **no se usa**, porque GitLab lo marca como experimental. Por eso se muestran los hallazgos del pipeline por severidad, y no «nuevos y corregidos» como en VS Code.
- **Ritmo de consultas** (propuesta de Claude; los números finos los ajusta quien construye):
  - con algo corriendo, cada 15 segundos;
  - si no, cada 60 segundos mientras la vista o la barra de estado lo necesiten;
  - con la ventana oculta o minimizada, solo los pipelines que se vieron corriendo, para el aviso;
  - un tope de repos consultados por vuelta;
  - y caché de lo que no cambia: proyectos y pipelines terminados.
- **Los logs de jobs** pueden ser enormes: se baja solo el final, con un tope de tamaño.
- **El cliente de la API se amplía** para hablar también GraphQL (`https://gitlab.com/api/graphql`) y para bajar texto plano (el log). La base sigue fija en gitlab.com y no viene de ninguna configuración. Se mantienen las mismas reglas: sin redirecciones y con mensajes de error fijos. Los tokens personales de respaldo (`termia-secreto`) funcionan igual que OAuth si tienen `read_api`.
- **El repo es público:** ni el código, ni las pruebas, ni este documento nombran empresas, grupos ni proyectos reales. Los ejemplos son inventados.
- **Todo en español**, con ortografía completa, como el resto de TermIA.

## Enfoques considerados

Qué mostrar:

- **A. Lo que se mueve en tus consolas: elegida** por el usuario. Responde justo lo que hoy le pregunta a Claude.
- **B. Monitor de pipelines propios.** Es más simple, pero no se fija en las consolas.
- **C. Tablero de promociones.** Útil, pero hecho a la medida de un solo flujo. Queda para después.
- **D. To-Dos de GitLab.** En los repos del usuario no hay revisores externos.

Cómo ligar repos a cada consola:

1. **Solo automático.** Sin configurar nada, pero no ve lo que se hace a mano fuera de la carpeta.
2. **Solo manual.** Preciso, pero hay que mantenerlo.
3. **Las dos: elegida** por el usuario.

## Lo que queda para quien construye

- Cómo repartir el código entre el proceso principal y la interfaz, siguiendo cómo está hecha hoy la vista GitLab (`src/main/gitlab/`, `src/renderer/src/components/gitlab/`).
- El ritmo exacto de consultas, el tope de repos por vuelta y el tamaño del final del log.
- Cómo leer la conversación de Claude sin leerla entera cada vez (por ejemplo, desde donde se quedó la vez anterior).
- Los íconos y colores de cada estado, dentro del estilo actual de TermIA.
- La pregunta exacta de «Explicar» para un job de CI.
