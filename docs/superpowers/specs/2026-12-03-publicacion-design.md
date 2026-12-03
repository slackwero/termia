# Publicar TermIA en GitHub

Diseño corto del 2026-12-03. Las decisiones del usuario se marcan como tales. El resto son decisiones de Claude, que el usuario dejó en sus manos («preparala bien para subirla … todo»).

## Para qué

El usuario quiere publicar TermIA: «quiero publicarla ya en github asi que preparala bien para subirla, que no lleves cosas personales, bien con su instalador, el readme bien armado donde explique cada feature que tiene, que se necesita para instalar, todo».

## Decisiones del usuario

- **Publicarla en GitHub,** en el repo que ya existe. Hoy es privado y pasa a público, con un release descargable.
- **Sin cuenta de desarrollador de Apple.** La app no se firma con un Developer ID ni se notariza.

## Decisiones de Claude

- **Todo el historial se publica.** La revisión de privacidad del árbol y de los 287 commits (2026-12-03) salió limpia. Solo aparecen:
  - el nombre del autor en `LICENSE`, a propósito;
  - el autor de una biblioteca de terceros (`vendor/mediaremote-adapter`);
  - rutas y tokens de prueba inventados.
- **Versión 1.0.0.**
- **Tres formas de instalar:**
  1. **Un comando** (`curl … | bash`) que:
     - baja el último release;
     - lo copia a `/Applications`;
     - y abre la app.

     Lo que baja `curl` no queda marcado como descargado de internet, así que macOS no pide confirmación. El README lo dice, con un enlace al script para revisarlo antes.
  2. **El `.dmg` del release.** La primera vez, macOS dice que no puede verificar al desarrollador, y hay que ir a Ajustes del Sistema › Privacidad y seguridad › «Abrir de todas formas». Desde macOS 15, el clic derecho › Abrir ya no lo salta. Como respaldo, `xattr -dr com.apple.quarantine /Applications/TermIA.app`.
  3. **Desde el código,** con `npm install` y `npm run dist`.
- **Solo Apple Silicon** (arm64), con macOS 13 o más nuevo: Electron 44 dejó macOS 12.
- **El release:** `TermIA-1.0.0-arm64.dmg` y `TermIA-1.0.0-arm64.zip`. El zip lo usa el instalador de un comando. Los arma un script, `scripts/publicar.sh`, que:
  - se niega con cambios sin commit;
  - corre las pruebas empaquetadas;
  - crea el release con `gh`.
- **README nuevo,** en español como todo el proyecto:
  - qué es, con capturas;
  - requisitos;
  - las tres formas de instalar;
  - cada función, con un índice;
  - lo opcional (Claude Code, los límites, GitLab y `config.json`);
  - privacidad y seguridad;
  - desarrollo;
  - licencias.
- **Capturas con datos inventados:**
  - las hace una prueba aparte, con una carpeta personal temporal y el GitLab falso de las pruebas;
  - no muestran nada de la máquina del usuario;
  - viven en `docs/capturas/`.
- **`THIRD_PARTY_NOTICES.md`:**
  - lo que va dentro de la app tiene licencia MIT (Electron, xterm.js, node-pty, CodeMirror, React, ripgrep);
  - `mediaremote-adapter` tiene la BSD de 3 cláusulas;
  - Electron ya incluye las licencias de Chromium.
- **El orden:**
  1. el README, las capturas, el instalador y las licencias de terceros;
  2. una última revisión de privacidad;
  3. el push;
  4. el repo público;
  5. el release.

## No metas

- Firmar ni notarizar (sin Developer ID).
- Builds para Intel, Linux o Windows.
- Homebrew (se puede agregar después).
- Traducir el README.
