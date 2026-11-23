# Consolas, Historial y colores (diseño corto)

Fecha: 2026-11-23. Ajustes pedidos tras usar TermIA en el trabajo diario, con capturas comparando con Warp.

## Por qué

El usuario quiere que la barra lateral se parezca más a las pestañas verticales de Warp: cerrar y manejar una consola desde la lista, sin ir a la tira de pestañas. Además, dos proyectos sin relación salían con el mismo color y no se distinguían.

## Qué cambia

1. **Espaciado de la consola:** el interlineado de xterm pasa de 1,0 a 1,25.
2. **Cerrar la última consola cierra TermIA.** Se deshace el reemplazo por una consola nueva (`3584f89`): si la tira queda sin pestañas (X, ⌘W, `exit` o el último editor), se cierra la ventana como en el diseño original. Si quedan editores abiertos, TermIA sigue con ellos.
3. **Al pasar el mouse** por una fila de la vista Consolas aparecen dos botones: ⋮ (menú) y × (cerrar, con la misma confirmación que la X de la pestaña).
4. **Rutas pasa a Historial**: título, ícono de la barra de actividad (un reloj) y textos. Sin el + del encabezado. Para agregar una favorita: clic derecho en una reciente, «Agregar a Favoritas».
5. **Consolas abiertas pasa a Consolas.**
6. **Colores sin choques:** cada proyecto abierto (en consolas o editores) recibe un color de la paleta que no tenga otro proyecto abierto, mientras alcancen los 8. Manda el color elegido por el usuario; el resto prefiere el del hash de su ruta, conserva el que ya tenía en la sesión si sigue libre y si no toma el siguiente libre. Las consolas de un mismo proyecto comparten color.
7. **Menú de la consola** (⋮ de la fila, clic derecho en la fila o en la pestaña): Fijar o Desfijar pestaña, Copiar rama, Copiar carpeta, Renombrar, Cerrar pestaña y la fila de colores.
   - **Fijar:** la consola pasa al principio de la tira, entre las fijadas, y arriba de la vista Consolas en el grupo «Fijadas», con un ícono de alfiler. No dura más que la consola.
   - **Color:** es del proyecto (todas sus consolas y editores) y se guarda entre sesiones, junto a los colores de las favoritas. «Automático» lo quita.

## Enfoques considerados

- **Color por consola** (como Warp, sin guardarse): descartado porque el color identifica al proyecto en la tira, el agrupado de Consolas y Historial.
- **Color por proyecto guardado** (elegido): un mapa ruta → color en la carpeta de datos, además del color de cada favorita.
- **Colores sin choques:** se descartó cambiar solo el hash (con 8 colores, cualquier hash choca); se asigna entre los proyectos abiertos.

## Fuera de alcance

Grupos de pestañas, compartir sesión y guardar configuraciones del menú de Warp.
