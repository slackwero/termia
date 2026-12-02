# Atajos del editor en la barra de estado

Diseño corto, aprobado el 2026-12-02.

## Para qué

Al editar un archivo en TermIA no se ve cómo guardar ni cómo salir. Los atajos existen (⌘S, ⌘W, ⌘F, ⌘Z), pero solo aparecen en el menú. La barra de estado los muestra mientras haya un editor activo, como hace nano al pie de la pantalla.

## Qué se ve

```
src/a.ts     ⌘S Guardar · ⌘W Cerrar · ⌘F Buscar · ⌘Z Deshacer     Ln 1, Col 1
```

- **Solo con un editor activo.** Con una consola activa, la barra queda igual que hoy.
- **Cada atajo es un botón**, y el clic hace lo mismo que el teclado:
  - Guardar usa el mismo camino que ⌘S del menú (`appStore.saveEditor`).
  - Cerrar usa el de ⌘W (`appStore.requestCloseEditor`): con cambios sin guardar, pide confirmación.
  - Buscar abre la búsqueda del editor (`openSearchPanel` de CodeMirror), igual que ⌘F.
  - Deshacer deshace en el editor (`undo` de CodeMirror), igual que ⌘Z.
  - Después de Guardar y Deshacer, el foco vuelve al editor. Buscar lo deja en el campo de búsqueda.
- **Guardar se destaca** cuando la pestaña tiene cambios sin guardar. Fue propuesta de Claude y quedó aprobada con el resto.
- **En una ventana angosta**, los atajos se esconden enteros, de derecha a izquierda, antes que el nombre del archivo y el cursor. Ninguno queda cortado a la mitad.
- Cada botón dice su atajo en `title` y en `aria-keyshortcuts`.

## Enfoques considerados

- **Botones en la barra de estado actual (elegido).** La barra ya existe, tiene el centro vacío con un editor activo y las acciones ya están en la interfaz.
- **Solo texto, sin clic** (como nano). Se descartó porque el clic cuesta poco y sirve más.
- **Una barra propia bajo el editor.** Se descartó: le quita una fila al editor para algo que cabe en la barra que ya está.

## Fuera de alcance

- Atajos configurables o una lista completa de los atajos del editor.
- La barra de las consolas.

## Pruebas

De punta a punta, en `tests/e2e/editor.spec.ts`: los cuatro atajos solo aparecen con un editor activo, cada clic hace lo mismo que su atajo, Guardar se destaca con cambios sin guardar y, en una ventana angosta, los atajos desaparecen antes que el archivo y el cursor.
