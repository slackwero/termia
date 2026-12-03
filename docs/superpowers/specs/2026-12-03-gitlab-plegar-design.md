# Plegar y desplegar en la vista GitLab

Diseño corto del 2026-12-03, aprobado por el usuario («si dale»). Las decisiones del usuario se marcan como tales; el resto son propuestas de Claude que el usuario aprobó con el diseño.

## Para qué

El usuario, con una captura de la vista GitLab llena de repos y pipelines: «me gustaria que pudieran abrir y cerrarse, porque cuando tenga varias consolas abiertas no se va a entender la parte de gitlab». Quiere plegar y desplegar los grupos de consola y los repos de cada grupo.

## Decisión del usuario

**La opción A:** la consola activa abierta y las otras plegadas, con un resumen. Se descartaron todo abierto como hoy (B) y todo plegado (C).

## Enfoques

- **Guardar lo plegado en la interfaz, en `localStorage`** (el elegido): es como TermIA ya recuerda el ancho de los paneles y la pestaña del panel de herramientas. Sobrevive a cerrar TermIA y no toca el proceso principal.
- Guardarlo en el proceso principal (junto a `gitlab-seguimiento.json`): más piezas (IPC, validación, archivo) para un dato que solo usa la vista.
- Solo en memoria: se pierde al cerrar TermIA.

## El diseño

**Grupos de consola**
- El encabezado del grupo es un botón con ▾ (abierto) o ▸ (plegado) y `aria-expanded`.
- Un grupo que nunca se tocó sigue a la consola activa: abierto si una de sus consolas es la activa, plegado si no. Al cambiar de consola, cambia con ella.
- Plegarlo o desplegarlo a mano manda y queda recordado para esa carpeta.
- Plegado muestra un resumen en el encabezado: la cantidad de repos y, si los hay, los pipelines que fallaron y los que corren (`3 repos · ✗ 1 falló · ⟳ 1 corriendo`). Si todo pasó, `3 repos · ✓`.
- «y N repos más» y «+ Seguir otro repo…» van dentro del grupo y se pliegan con él.

**Repos**
- El encabezado del repo (nombre y rama) también es un botón con ▾/▸. La × para dejar de seguir sigue a la vista, aparte.
- Por defecto están abiertos. Lo que se pliegue o despliegue a mano queda recordado por carpeta y repo.
- Plegado muestra una línea de resumen: sus MRs con el estado de su pipeline (`✓ !43`), cuántos pipelines más tiene y cuáles fallaron o corren, y la seguridad del pipeline más relevante (`1 media`). Un repo con error, sin clon o sin nada muestra ese mismo texto.

**Lo demás**
- El clic en un aviso o en el pipeline de la barra de estado abre el grupo y el repo donde está ese pipeline, aunque estuvieran plegados, y eso queda recordado como abierto.
- Lo recordado tiene un tope (las 200 carpetas y los 400 repos tocados más recientemente).

## No metas

- Las filas de pipelines de MRs que ya no están abiertos (`refs/merge-requests/…`): se verán aparte, si el usuario quiere.
- «Plegar todo» o «desplegar todo».
- Plegar dentro de un repo (MRs o pipelines sueltos).

## Lo que queda al constructor

El texto exacto de los resúmenes, el lugar del módulo de estado y los estilos, siguiendo lo que ya usa la vista.
