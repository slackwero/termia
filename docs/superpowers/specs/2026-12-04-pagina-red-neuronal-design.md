# Página de presentación: la red neuronal

Fecha: 2026-12-04. Archivo: `docs/index.html` (GitHub Pages).

## Qué y por qué

La página de presentación se veía como bloques de funciones quietos, en dos columnas alternadas. El pedido fue rehacer cómo se ve, no lo que dice: una página más dinámica que, al bajar, siga una traza que cuente una secuencia, con las cosas apareciendo en armonía. Se mantienen el contenido, el recorrido animado de la portada (la ventana de ejemplo con sus 8 capítulos) y los colores de TermIA.

La traza sale del logo de TermIA, que es un prompt `>_` con trazas de red neuronal: neuronas que bajan y conectan las funciones.

## Metas, no metas y anti-metas

- **Metas:** que la página cuente una secuencia guiada por el scroll; que cada función aparezca cuando la señal la alcanza; que la llegada al comando de Instalar llame la atención; logo grande en la portada; pantallas fieles a la app.
- **No metas:** cambiar textos, el recorrido o las capturas; agregar dependencias o servicios externos.
- **Anti-metas:** que la red tape títulos o textos; esconder contenido sin JavaScript o con «Reducir movimiento»; maquetas genéricas en lugar de pantallas de TermIA.

## Opciones que se consideraron

Se mostraron como bocetos navegables:

- **A · Un axón que baja:** una fibra turquesa que avanza con el scroll y abre una neurona por función.
- **B · Una red que se enciende:** una red tenue que cubre la página; la señal salta de nodo en nodo.
- **C · Las ramas del logo:** un tronco central con ramas a 45° y anillos, como el dibujo del logo. Descartada.
- **A + B:** el recorrido de la A, que no tapa títulos ni textos, sobre el fondo dinámico de la B. **Elegida.**

## Lo decidido

- **Fondo:** una red neuronal tenue rodea los textos y las pantallas y parpadea cerca de lo que se está mirando.
- **Axón:** nace bajo la barra de capítulos del recorrido y se dibuja con el scroll; su punta va al 74 % del alto de la ventana. Baja por el margen izquierdo junto a cada función, hasta pasar su texto y su pantalla, y cruza entre secciones.
- **Neuronas:** una por sección, en el color que esa función tiene en la app (ámbar de Claude, rojo de error, verde, naranja, azul, amarillo, morado, turquesa). Al llegar la señal, la neurona dispara: onda, dendritas y una ráfaga en la red de alrededor. El texto aparece, y la dendrita larga toca su pantalla, que se destapa desde ese borde.
- **Llegada:** el axón entra al comando de Instalar por la izquierda. Antes muestra solo `$ ▍`. Al tocarlo salen ondas, una luz recorre el borde por arriba y por abajo, el comando se escribe solo, Copiar rebota con un anillo y el borde queda respirando.
- **Portada:** el logo completo y grande (ícono, «Term» claro e «IA» turquesa) sobre el titular.
- **Pantallas:** las de la página (estados de Claude, Explicar, Sugerencias) y las capturas reales con datos inventados.
- **Accesibilidad:** sin JavaScript todo se ve. Con «Reducir movimiento», la red queda dibujada y quieta, y nada se esconde. La capa de la red es decorativa (`aria-hidden`).

## Lo que queda al constructor

Los colores exactos de cada neurona, las duraciones y la densidad de la red. También la geometría en pantallas angostas: en el celular, la red va sin dendritas largas.
