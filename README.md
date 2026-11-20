# TermIA

Una app de terminal para macOS, a medio camino entre Warp y VS Code, con integración a [Claude Code](https://claude.com/claude-code).

El nombre junta tres palabras: **Term**inal, **IA** (inteligencia artificial) y **mía**, porque está hecha a la medida de quien la usa.

> **Estado: en diseño.** Todavía no hay código; las funciones de abajo son el plan, no algo que ya funcione.

## Qué se quiere lograr

- **Varias consolas** en una sola ventana, con terminales reales.
- **Barra de actividad al estilo VS Code:** un menú lateral que cambia la vista de la barra lateral. Mostraría las consolas abiertas, los merge requests abiertos y el historial y los favoritos de rutas y proyectos.
- **Integración con Claude Code sin API key:** usa la CLI de Claude Code con la misma sesión y el mismo plan de suscripción, sin consumo de API aparte.
- **Límites de uso de Claude** visibles en la barra superior.
- **Secretos desde el Llavero de macOS**, para que nunca queden en archivos ni en el historial de la shell.
- **Estado de `caffeinate`**, con un botón para activarlo o desactivarlo sin tocar los que lanzan otros programas.
- **Panel de puertos:** qué está escuchando y en qué interfaz.
- **App instalable:** un `.app` normal que se abre desde el Dock o Spotlight.

## Stack previsto

Electron + TypeScript + React + [xterm.js](https://xtermjs.org/) + [node-pty](https://github.com/microsoft/node-pty). Es el mismo motor de terminal que usa VS Code. Todavía no está confirmado.

## Licencia

[MIT](LICENSE)
