# Software de terceros

TermIA se distribuye con la licencia MIT (ver [`LICENSE`](LICENSE)). La app instalable incluye el software de terceros de esta lista, cada uno con su licencia.

| Componente | Para qué | Licencia |
|---|---|---|
| [Electron](https://www.electronjs.org/) | La app de escritorio | MIT. Incluye Chromium y Node.js; sus licencias van dentro de la app (`LICENSES.chromium.html`). |
| [xterm.js](https://xtermjs.org/) y sus complementos fit, unicode11, web-links y webgl | La terminal | MIT |
| [node-pty](https://github.com/microsoft/node-pty) | Las consolas (pseudoterminales) | MIT |
| [React](https://react.dev/) | La interfaz | MIT |
| [CodeMirror 6](https://codemirror.net/) | El editor y la pestaña del log | MIT |
| [@vscode/ripgrep](https://github.com/microsoft/vscode-ripgrep) | Trae el binario de ripgrep | MIT |
| [ripgrep](https://github.com/BurntSushi/ripgrep) | La búsqueda global | MIT o Unlicense, a elección |
| [mediaremote-adapter](https://github.com/ungive/mediaremote-adapter) | El «Ahora suena» de YouTube Music | BSD de 3 cláusulas. Copia en `vendor/mediaremote-adapter/`, con su [`LICENSE`](vendor/mediaremote-adapter/LICENSE) y su origen en [`ORIGEN.md`](vendor/mediaremote-adapter/ORIGEN.md). |

Las herramientas que solo se usan para compilar y probar (electron-vite, electron-builder, Vite, TypeScript, Vitest y Playwright) no van dentro de la app.
