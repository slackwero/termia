# TermIA — Secretos desde el Llavero: plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que cada consola de TermIA pueda cargar secretos del Llavero de macOS como variables de entorno, sin que el valor pase por el historial, la pantalla ni TermIA, con una llave en la pestaña y Claude Code corriendo sin ellos.

**Architecture:** Casi todo vive en la integración de zsh: un archivo nuevo, `termia-secretos.zsh`, con el comando `termia-secreto`, el filtro del historial y la protección de Claude Code. Se engancha a los `precmd` y `preexec` que ya existen. La shell le avisa a la interfaz qué hay cargado con una marca nueva `633;S`, que lleva solo nombres. La interfaz la lee como las demás marcas y dibuja la llave. La interfaz nunca toca valores ni el Llavero.

**Tech Stack:** zsh 5.9, `/usr/bin/security`, TypeScript, React, xterm.js, Vitest (unitarias y de integración dentro de Electron), Playwright.

**Spec:** `docs/superpowers/specs/2026-11-21-boveda-de-secretos-design.md`

## Global Constraints

- Rama `secretos`, creada desde `prototipo-1` para el commit del spec y este plan.
- `security` siempre por su ruta absoluta, `/usr/bin/security`, con los argumentos como arreglo. Nunca `-A`.
- El valor nunca va como argumento, nunca se imprime y nunca llega al JavaScript de TermIA. Para leerlo se usa `-g`, no `-w`.
- Ítem: servicio `termia:<nombre>`, cuenta `<VARIABLE>` y etiqueta `TermIA: <nombre>`.
- **Nombre:** `^[a-z0-9][a-z0-9._-]{0,63}$`.
- **Variable:** `^[A-Z_][A-Z0-9_]{0,63}$`, fuera de la lista prohibida del spec, que es un mínimo:
  - `PATH HOME SHELL USER LOGNAME TMPDIR PWD OLDPWD IFS TERM LANG ZDOTDIR HISTFILE FPATH PS1 PS2 PS3 PS4 PROMPT* LC_*`
  - `DYLD_* LD_* BASH_ENV ENV NODE_OPTIONS NODE_PATH PYTHONPATH PYTHONSTARTUP PERL5LIB PERL5OPT RUBYOPT RUBYLIB GIT_SSH_COMMAND GIT_EXEC_PATH GIT_CONFIG_*`
  - `TERMIA_* ELECTRON_* CLAUDE*`
- Toda función de zsh nueva empieza con `emulate -L zsh` y `setopt no_xtrace`: `emulate -L zsh` no apaga `xtrace`.
- `zshaddhistory` devuelve **1**, nunca 2, para las líneas con secretos.
- Marca: `OSC 633;S;<VARIABLE>=<nombre>,…;<nonce>`. Con la lista vacía es `633;S;;<nonce>`. La interfaz descarta listas de más de 32 entradas o con alguna entrada inválida.
- Textos fijos, tal cual. `<V>` es la variable, `<n>` el nombre y `<p>` el programa.

  | Dónde | Texto |
  |---|---|
  | `cargar`, al terminar | `Cargué <V> (<n>) en esta consola.` |
  | `cargar`, si la variable ya tenía valor | `<V> ya tenía un valor; lo reemplacé. Al descargar quedará sin valor.` |
  | `descargar` | `Descargué <V> (<n>).` |
  | Ítem que no existe | `No encontré el secreto «<n>» en el Llavero. Guárdalo con: termia-secreto guardar <n> VARIABLE` |
  | Otro error de `security` | `No pude leer «<n>» del Llavero (security salió con <código>). ¿Está bloqueado o negaste el permiso?` |
  | `guardar` con un tercer argumento | `El valor no va en la línea de comandos: security te lo pedirá.` |
  | `guardar` con un nombre que ya existe con otra variable | `«<n>» ya existe para <OTRA>. Bórralo primero con: termia-secreto borrar <n>` |
  | `borrar` | `¿Borrar «<n>» del Llavero? [s/N]` |
  | Historial | `TermIA: esta línea no se guardó en el historial porque parece tener un secreto. Para la próxima: termia-secreto guardar.` |
  | Al ocultarle los secretos a un programa | `TermIA: <p> corre sin tus secretos (<V1>, <V2>).` |
  | Tooltip de la llave | `Secretos cargados: <V> (<n>), <V> (<n>)` |
  | Acción del menú | `Descargar de esta consola` |
  | Acción deshabilitada | `Termina lo que está corriendo o borra lo escrito` |

- Las pruebas usan un llavero temporal (`tests/support/keychain.ts`) y nunca el de sesión. Usan un `claude` falso, nunca el real; antes de usarlo, verifican que `command -v claude` apunte al falso.
- Los valores de prueba son inventados. Ningún literal de prueba imita el formato completo de un token real: nada de `glpat-` seguido de 20 caracteres.
- Repo público: sin datos personales, rutas personales, organizaciones ni tokens. Revisar el diff antes de cada commit.
- Textos y comentarios en español, con ortografía completa; identificadores de TypeScript en inglés.
- Los commits van en español, con prefijo convencional, y terminan con `Claude-Session: https://claude.ai/code/session_01Lq6JSGJeaQQwMXDVnXYPSz`.
- Suites:
  - `npm test`: unitarias.
  - `npm run test:integration`: zsh y pty dentro de Electron.
  - `npm run test:e2e`: Playwright.
  - `npm run typecheck`.
  - `npm run test:packaged`: la app empaquetada.

## Review Focus

1. **Valores con caracteres especiales** (espacio, comillas, `$`, `\`, `;`, `ñ`, tabulación, salto de línea interno): `cargar` exporta el valor exacto, sin mostrarlo. Prueba en la tarea 1, comparando un hash.
2. **Opciones del usuario** (`setopt xtrace`, `nounset`): el valor no aparece en la traza y nada falla. Pruebas en las tareas 1 y 4.
3. **Ítem creado a mano con una cuenta inválida** (`PATH`, `con espacio`): `cargar` se niega y no exporta nada. Prueba en la tarea 1.
4. **Pegar varias líneas** con un token en la segunda: el bloque no se guarda en el historial. Prueba en la tarea 2.
5. **La misma variable cargada desde otro nombre:** queda el nombre nuevo, en la shell y en la marca. Prueba en la tarea 3.

Sin prueba automática, porque abriría un diálogo de macOS: el Llavero bloqueado o el permiso negado. Se revisa en el código que cualquier código distinto de 0 y de 44 dé el mensaje de error y no exporte nada.

---

## Mapa de archivos

```
resources/shell/zsh/termia-secretos.zsh   nuevo: termia-secreto, historial, protección de Claude, marca
resources/shell/zsh/termia-hooks.zsh       carga termia-secretos.zsh y lo llama desde precmd y preexec
tests/support/keychain.ts                  nuevo: llavero temporal para integración y e2e
tests/integration/helpers.ts               runShell aprende a responder preguntas
tests/integration/secrets.test.ts          nuevo
src/renderer/src/terminal/marks.ts         parseSecretsMark
src/renderer/src/terminal/integration.ts   reparte 633;S y 633;E
src/renderer/src/state/consoleState.ts     secrets, evento 'secrets', secretsLabel, canUnloadSecrets
src/renderer/src/state/store.ts            unloadSecrets
src/renderer/src/components/SecretsMenu.tsx  nuevo
src/renderer/src/components/TabStrip.tsx   la llave
src/renderer/src/styles.css                estilos de la llave y el menú
tests/unit/marks.test.ts, tests/unit/consoleState.test.ts
tests/e2e/secrets.spec.ts                  nuevo
tests/packaged/checklist.spec.ts           el comando existe en la app empaquetada
README.md                                  sección "Secretos"
```

---

### Task 1: El comando `termia-secreto`

**Files:**
- Create: `resources/shell/zsh/termia-secretos.zsh`
- Modify: `resources/shell/zsh/termia-hooks.zsh` (cargar el archivo nuevo)
- Create: `tests/support/keychain.ts`
- Modify: `tests/integration/helpers.ts` (`runShell` con respuestas)
- Create: `tests/integration/secrets.test.ts`

**Interfaces:**
- Produces (zsh):
  - `termia-secreto <guardar|cargar|descargar|lista|borrar|ayuda> …`
  - `__termia_nombre_valido <nombre>` y `__termia_variable_valida <VAR>`: devuelven 0 o 1.
  - Estado no exportado: `typeset -gA __termia_secretos_nombre` (variable → nombre) y `typeset -gA __termia_secretos_valor` (variable → valor).
  - `__termia_llavero`: ruta de un llavero alternativo, vacía por defecto. Solo vale si **no** está exportada (`${(t)__termia_llavero}` sin `export`); si viene exportada, por ejemplo heredada del entorno, `cargar`, `lista` y `borrar` fallan con un mensaje y no llaman a `security`. Si tiene valor, va como último argumento de `security`. Con ella definida, `guardar` se niega antes de llamar a `add-generic-password`, porque con `-w` al final no se le puede pasar un llavero.
- Produces (TS):
  - `makeTempKeychain(items: { name: string; variable: string; value: string }[]): { path: string; dispose(): void }` en `tests/support/keychain.ts`.
  - `runShell(home, lines, cwd = home, answers: { prompt: string; reply: string }[] = [])`: cada respuesta se escribe una vez, en orden, sin Enter, cuando su `prompt` aparece en la salida.

Datos que el plan ya verificó en macOS 26:
- `security create-keychain` no agrega el llavero a la lista del usuario y leerlo no abre diálogos.
- Si el ítem no existe, `security` devuelve 44, también cuando el llavero indicado no existe.
- `find-generic-password -s …`, sin `-g` ni `-w`, imprime la línea `    "acct"<blob>="<CUENTA>"` y no pide permiso.
- `-g` escribe en la salida de error `password: "<valor>"`, o `password: 0x<HEX MAYÚSCULAS>  "…"` si el valor tiene un carácter fuera de lo simple; una barra invertida basta para que salga en hexadecimal.
- `dump-keychain <llavero>` lista bloques con `"acct"<blob>="…"` y luego `"svce"<blob>="termia:…"`.

- [ ] **Step 1: Escribir `tests/support/keychain.ts` y las pruebas que fallan**

`makeTempKeychain` crea `<tmp>/termia-llavero-<aleatorio>/prueba.keychain-db` con `create-keychain -p <clave aleatoria>`, quita el bloqueo automático con `set-keychain-settings` y agrega cada ítem con `add-generic-password -a <variable> -s termia:<name> -l "TermIA: <name>" -w <value> <ruta>`. `dispose` hace `delete-keychain` y borra la carpeta.

En `tests/integration/secrets.test.ts` (`VALOR = 'valor-de-prueba-7f3a'`; `LLAVERO(kc)` es la línea `__termia_llavero='<kc.path>'`):

```ts
it('cargar exporta sin mostrar el valor; descargar lo quita', async () => {
  // líneas: LLAVERO, 'termia-secreto cargar demo',
  //   'print -r -- "LARGO=${#DEMO_TOKEN} T=${(t)DEMO_TOKEN}"',
  //   'termia-secreto descargar', 'print -r -- "DESPUES=${DEMO_TOKEN:-vacío}"', 'exit'
  expect(out).toContain('Cargué DEMO_TOKEN (demo) en esta consola.')
  expect(out).toContain(`LARGO=${VALOR.length} T=scalar-export`)
  expect(out).toContain('Descargué DEMO_TOKEN (demo).')
  expect(out).toContain('DESPUES=vacío')
  expect(out).not.toContain(VALOR)
})
it('carga exacto un valor con caracteres especiales', async () => {
  // valor: `a b'c"$d\\e;ñ\tz\nfin`. Línea: 'print -rn -- "$DEMO_TOKEN" | shasum -a 256'
  expect(out).toContain(createHash('sha256').update(ESPECIAL).digest('hex'))
})
it('con setopt xtrace, el valor no aparece en la traza', …)        // not.toContain(VALOR)
it('un ítem que no existe da el mensaje y no exporta', …)           // 'No encontré el secreto «nada» en el Llavero.'
it('rechaza un ítem cuya cuenta no es una variable permitida', …)   // cuentas 'PATH' y 'con espacio': PATH no cambia, código 1
it('rechaza nombres inválidos sin llamar a security', …)            // '-x', 'Mayus', '../a'
it('ignora __termia_llavero si viene exportado', …)                 // export __termia_llavero=…; cargar demo → error, DEMO_TOKEN vacío
it('lista muestra nombre → VARIABLE y marca los cargados', …)        // 'demo → DEMO_TOKEN (cargado)', 'otro → OTRO_TOKEN'
it('borrar con s borra el ítem y lo descarga; con n no', …)          // answers: [{ prompt: '¿Borrar «demo» del Llavero? [s/N]', reply: 's' }]; después cargar → 'No encontré'
it('guardar rechaza un tercer argumento y un nombre con otra variable', …)
it('guardar se niega con un llavero alternativo', …)                 // nunca llega a add-generic-password
```

- [ ] **Step 2: Correrlas para ver que fallan**

Run: `npm run test:integration -- tests/integration/secrets.test.ts`
Expected: FAIL. `termia-secreto: command not found`.

- [ ] **Step 3: Implementar**

- Extender `runShell` con `answers`.
- Crear `termia-secretos.zsh` y cargarlo al final de la parte de definiciones de `termia-hooks.zsh` con `. "${${(%):-%x}:A:h}/termia-secretos.zsh"`. Así también funciona cuando una prueba carga `HOOKS_FILE` directo con `zsh -f`.
- `cargar` hace dos llamadas: la primera sin `-g`, para ver si existe y leer la cuenta; la segunda con `-g`, mandando la salida estándar a `/dev/null`. Decodifica `0x<HEX>` con `printf`, convirtiendo cada par en `\xHH`, y rechaza el byte `00`.
- Todo el valor vive en variables `local`. `lista` lee `dump-keychain`.
- `borrar` confirma con `read -k 1` y solo acepta `s` o `S`.

- [ ] **Step 4: Verificar**

Run: `npm run test:integration`
Expected: PASS, incluidas las pruebas anteriores de `zshIntegration.test.ts`.

- [ ] **Step 5: Commit** — `feat: comando termia-secreto que carga secretos del Llavero en la consola`

---

### Task 2: Historial sin secretos

**Files:**
- Modify: `resources/shell/zsh/termia-secretos.zsh`
- Modify: `tests/integration/secrets.test.ts`

**Interfaces:**
- Produces (zsh):
  - `__termia_parece_secreto <línea>`: devuelve 0 si la línea parece tener un secreto.
  - `__termia_historial <línea>`: el hook. Imprime el aviso en la salida de error y devuelve 1, o devuelve 0. Se registra con `typeset -ga zshaddhistory_functions; zshaddhistory_functions+=(__termia_historial)`.

- [ ] **Step 1: Pruebas que fallan**

Tabla, con `execFileSync('zsh', ['-f', '-c', "source HOOKS_FILE; __termia_parece_secreto \"$1\" && print si || print no", 'x', línea])`:

| Sí | No |
|---|---|
| `export GITLAB_TOKEN=abc123` | `export GITLAB_TOKEN=$(security find-generic-password -s x -g)` |
| `curl -H "PRIVATE-TOKEN: glpat-xx" https://ejemplo` | `export GITLAB_TOKEN="$OTRO"` |
| `GH=ghp_xx ./x` | `export GITLAB_TOKEN=` |
| `export api_key='zzz'` | `echo hola` |
| `MY_PASSWORD="hola" ./run` | `termia-secreto cargar gitlab` |
| `x sk-ant-xx` | `git log --grep token` |
| `aws AKIAABCDEFGHIJKLMNOP` | `unset GITLAB_TOKEN` |
| `export S=xoxb-1` | |
| `echo uno` + salto de línea + `export DB_PASSWORD=x` | |

Además, por cada modo (ninguno, `inc_append_history` y `share_history`), con `runShell` y un `.zshrc` que define `HISTFILE=$HOME/hist`, `SAVEHIST=100`, `HISTSIZE=100` y `setopt <modo>`. Líneas: `export GITLAB_TOKEN=abc123`, `echo normal`, `termia-secreto ayuda`, `fc -W`, `exit`.

```ts
const hist = readFileSync(join(home, 'hist'), 'utf8')
expect(hist).not.toContain('abc123')
expect(hist).toContain('echo normal')
expect(hist).toContain('termia-secreto ayuda')
expect(out).toContain('TermIA: esta línea no se guardó en el historial porque parece tener un secreto.')
```

- [ ] **Step 2:** Run: `npm run test:integration -- tests/integration/secrets.test.ts` — Expected: FAIL en las pruebas nuevas.
- [ ] **Step 3:** Implementar los patrones del spec, más los que encuentres de la misma clase, y registrar el hook.
- [ ] **Step 4:** Run: `npm run test:integration` — Expected: PASS.
- [ ] **Step 5: Commit** — `feat: el historial no guarda líneas con pinta de secreto`

---

### Task 3: Seguimiento en el prompt y marca `633;S`

**Files:**
- Modify: `resources/shell/zsh/termia-secretos.zsh` y `resources/shell/zsh/termia-hooks.zsh`
- Modify: `tests/integration/secrets.test.ts`

**Interfaces:**
- Consumes: el estado de la tarea 1 y `__termia_osc` de `termia-hooks.zsh`.
- Produces (zsh): `__termia_secretos_precmd`, sin argumentos. `__termia_precmd` la llama después de emitir `133;D` y antes de OSC 7. Hace tres cosas, en orden:
  1. Repone lo que se haya ocultado (el uso llega en la tarea 4).
  2. Deja de seguir las variables que el usuario borró o cambió.
  3. Emite `633;S;<lista>;$__termia_nonce`, con la lista ordenada por variable.

- [ ] **Step 1: Pruebas que fallan**

Con `osc633Payloads(out).filter((p) => p.startsWith('S;'))`:

- Tras `cargar demo`: incluye `S;DEMO_TOKEN=demo;n0nce5eguro`.
- Antes de cargar, la primera marca es `S;;n0nce5eguro`.
- Tras `unset DEMO_TOKEN`: la marca siguiente es `S;;…` y `termia-secreto lista` ya no dice `(cargado)`.
- Tras `export DEMO_TOKEN=otro`: deja de seguirla.
- Dos ítems con la misma variable, `demo` y `demo2`: tras cargar `demo` y luego `demo2`, la marca es `S;DEMO_TOKEN=demo2;…`.
- Con `setopt nounset` en el `.zshrc`, nada imprime `parameter not set`.

- [ ] **Step 2:** Run: `npm run test:integration -- tests/integration/secrets.test.ts` — Expected: FAIL.
- [ ] **Step 3:** Implementar y llamar desde `__termia_precmd`. Actualizar el comentario de cabecera de `termia-hooks.zsh` con la marca nueva.
- [ ] **Step 4:** Run: `npm run test:integration` — Expected: PASS.
- [ ] **Step 5: Commit** — `feat: la shell avisa qué secretos tiene cargados`

---

### Task 4: Claude Code corre sin secretos

**Files:**
- Modify: `resources/shell/zsh/termia-secretos.zsh` y `resources/shell/zsh/termia-hooks.zsh`
- Modify: `tests/integration/secrets.test.ts`

**Interfaces:**
- Produces (zsh):
  - `typeset -ga termia_sin_secretos`: vale `(claude)` solo si el usuario no la definió.
  - `__termia_lanza_protegido <texto>`: devuelve 0 si el texto lanza un programa de la lista y deja su nombre en `REPLY`.
  - `__termia_secretos_preexec <texto>`: `__termia_preexec` la llama con `$3`, el texto completo con los alias ya expandidos. Si corresponde, hace `unset` de las variables seguidas, marca `__termia_secretos_ocultos=1` e imprime el aviso.
  - `__termia_secretos_precmd` repone las variables si `__termia_secretos_ocultos` está marcada.

- [ ] **Step 1: Pruebas que fallan**

`__termia_lanza_protegido`, en una tabla con `zsh -f -c`:

| Sí | No |
|---|---|
| `claude` | `echo claude` |
| `claude -p x` | `./script` |
| `/opt/x/bin/claude` | `claudette` |
| `command claude` | `git commit -m claude` |
| `env X=1 claude` | `cat claude.md` |
| `env -i claude` | `claude` con `termia_sin_secretos=()` |
| `X=1 claude` | |
| `cd x && claude` | |
| `echo hola \| claude` | |
| `nohup claude &` | |
| `time claude` | |
| `'claude'` | |
| `aider` con `termia_sin_secretos=(claude aider)` | |

De punta a punta con `runShell`:
- Preparación: un `claude` falso en una carpeta temporal (`#!/bin/sh` que imprime `VE=si` o `VE=no` según `DEMO_TOKEN`) y un `./ver.sh` igual, que imprime `VER=si` o `VER=no`.
- Primeras líneas: `path=('<dir>' $path)` y luego `[[ $(command -v claude) == '<dir>/claude' ]] || exit 9`.
- Con el secreto cargado, se corren `claude`, `alias cc='claude -p'`, `cc x`, `cd . && claude` y `echo hola | claude`. Cada uno imprime `VE=no`, y la salida trae `TermIA: claude corre sin tus secretos (DEMO_TOKEN).`
- Después de cada uno, `print -r -- "R=${DEMO_TOKEN:+si}"` imprime `R=si`.
- `./ver.sh` imprime `VER=si`.
- Con `setopt nounset`, sin errores.

- [ ] **Step 2:** Run: `npm run test:integration -- tests/integration/secrets.test.ts` — Expected: FAIL.
- [ ] **Step 3:** Implementar. Separar `$3` con `${(z)…}` y quitar las comillas con `${(Q)…}`. Revisar cada palabra en posición de comando, saltando las asignaciones y `command`, `builtin`, `exec`, `noglob`, `nocorrect`, `nohup`, `time` y `env` con sus opciones y asignaciones. Comparar `${palabra:t}`.
- [ ] **Step 4:** Run: `npm run test:integration` — Expected: PASS.
- [ ] **Step 5: Commit** — `feat: Claude Code corre sin los secretos de la consola`

---

### Task 5: La interfaz lee la marca

**Files:**
- Modify: `src/renderer/src/terminal/marks.ts`, `src/renderer/src/terminal/integration.ts` y `src/renderer/src/state/consoleState.ts`
- Test: `tests/unit/marks.test.ts` y `tests/unit/consoleState.test.ts`

**Interfaces:**
- Produces:
  - `export interface LoadedSecret { variable: string; name: string }` en `consoleState.ts`.
  - `ConsoleState.secrets: LoadedSecret[]`, que empieza como `[]`.
  - Evento `{ type: 'secrets'; secrets: LoadedSecret[] }`. `'exited'` deja `secrets: []`.
  - `parseSecretsMark(data: string, nonce: string): LoadedSecret[] | null` en `marks.ts`, donde `data` es lo que va después de `633;`.
  - `secretsLabel(secrets: LoadedSecret[]): string` y `canUnloadSecrets(s: ConsoleState): boolean` en `consoleState.ts`. El segundo da verdadero si hay secretos, la fase es `prompt` y `!typedSincePrompt`.
  - En `integration.ts`, el handler de 633 manda `S;…` a `parseSecretsMark` y despacha `secrets` si no es `null`. Lo demás sigue yendo a `parseCommandLine`.

- [ ] **Step 1: Pruebas que fallan**

```ts
expect(parseSecretsMark(`S;GITLAB_TOKEN=gitlab,NPM_TOKEN=npm;${N}`, N)).toEqual([
  { variable: 'GITLAB_TOKEN', name: 'gitlab' }, { variable: 'NPM_TOKEN', name: 'npm' }])
expect(parseSecretsMark(`S;;${N}`, N)).toEqual([])
expect(parseSecretsMark('S;A=b', N)).toBeNull()                    // sin nonce
expect(parseSecretsMark(`S;A=b;otro`, N)).toBeNull()               // nonce ajeno
expect(parseSecretsMark(`S;path=x;${N}`, N)).toBeNull()            // variable inválida
expect(parseSecretsMark(`S;A=-x;${N}`, N)).toBeNull()              // nombre inválido
expect(parseSecretsMark(`S;${Array.from({ length: 33 }, (_, i) => `V${i}=n`).join(',')};${N}`, N)).toBeNull()
expect(parseSecretsMark(`E;ls;${N}`, N)).toBeNull()
// reducer
expect(consoleReducer(s, { type: 'secrets', secrets: [x] }).secrets).toEqual([x])
expect(consoleReducer(withSecrets, { type: 'exited', exitCode: 0 }).secrets).toEqual([])
expect(consoleReducer(exited, { type: 'secrets', secrets: [x] }).secrets).toEqual([])
expect(secretsLabel([x, y])).toBe('Secretos cargados: GITLAB_TOKEN (gitlab), NPM_TOKEN (npm)')
expect(canUnloadSecrets({ ...atPrompt, secrets: [x] })).toBe(true)
expect(canUnloadSecrets({ ...atPrompt, secrets: [x], typedSincePrompt: true })).toBe(false)
expect(canUnloadSecrets({ ...running, secrets: [x] })).toBe(false)
expect(canUnloadSecrets({ ...atPrompt, secrets: [] })).toBe(false)
```

- [ ] **Step 2:** Run: `npm test -- tests/unit/marks.test.ts tests/unit/consoleState.test.ts` — Expected: FAIL.
- [ ] **Step 3:** Implementar. Si la lista nueva es igual a la anterior, el reducer devuelve el mismo estado.
- [ ] **Step 4:** Run: `npm test && npm run typecheck` — Expected: PASS.
- [ ] **Step 5: Commit** — `feat: la interfaz sabe qué secretos tiene cada consola`

---

### Task 6: La llave en la pestaña

**Files:**
- Create: `src/renderer/src/components/SecretsMenu.tsx`
- Modify: `src/renderer/src/components/TabStrip.tsx`, `src/renderer/src/state/store.ts` y `src/renderer/src/styles.css`
- Create: `tests/e2e/secrets.spec.ts`

**Interfaces:**
- Consumes: `secretsLabel`, `canUnloadSecrets`, `LoadedSecret` (tarea 5), `clampMenuPosition` y `makeTempKeychain` (tarea 1).
- Produces:
  - `appStore.unloadSecrets(id: ConsoleId): void`. Si `canUnloadSecrets`, escribe `termia-secreto descargar\r`, despacha `userInput` y le da el foco a la terminal; si no, no hace nada.
  - `SecretsMenu({ console, x, y, onClose })`, con `data-testid="secrets-menu"`. Se cierra con Escape o con un clic afuera, como `RouteMenu`.
  - En la pestaña, un botón `tab__secrets` con `data-testid="tab-secrets"` y `title` y `aria-label` iguales a `secretsLabel`. Solo aparece si hay secretos y va antes de `tab__close`.

- [ ] **Step 1: Prueba e2e que falla**

En `tests/e2e/secrets.spec.ts`, con un llavero temporal que tiene `demo` → `DEMO_TOKEN` = `VALOR`:

```ts
await typeInConsole(win, `__termia_llavero='${kc.path}'\ntermia-secreto cargar demo\n`)
await expect(win.locator(`${activeTab} [data-testid="tab-secrets"]`)).toHaveAttribute('title', 'Secretos cargados: DEMO_TOKEN (demo)')
await expect(win.locator(ACTIVE_ROWS)).not.toContainText(VALOR)
await clickMenu(app, 'new-console')
await expect(win.locator(`${activeTab} [data-testid="tab-secrets"]`)).toHaveCount(0)
// volver a la primera pestaña
await win.locator(`${firstTab} [data-testid="tab-secrets"]`).click()
await win.getByRole('button', { name: 'Descargar de esta consola' }).click()
await expect(win.locator(`${firstTab} [data-testid="tab-secrets"]`)).toHaveCount(0)
await typeInConsole(win, 'echo "V=${DEMO_TOKEN:-vacío}"\n')
await expect(win.locator(ACTIVE_ROWS)).toContainText('V=vacío')
```

Un segundo caso: con `sleep 30` corriendo en esa consola, el botón aparece deshabilitado y con el `title` `Termina lo que está corriendo o borra lo escrito`.

- [ ] **Step 2:** Run: `npm run test:e2e -- tests/e2e/secrets.spec.ts` — Expected: FAIL. No existe `tab-secrets`.
- [ ] **Step 3: Implementar**
  - El menú se abre bajo la llave, con `getBoundingClientRect`.
  - Lista cada secreto como `VARIABLE (nombre)`.
  - Reusa el estilo visual de `.route-menu`.
  - La llave es un SVG de 12 px en el ámbar de la paleta (`#F2B366`) y entra en una pestaña de 96 px.
- [ ] **Step 4:** Run: `npm run typecheck && npm test && npm run test:e2e` — Expected: PASS en toda la suite.
- [ ] **Step 5: Commit** — `feat: llave en la pestaña con los secretos cargados y botón para descargarlos`

---

### Task 7: README y app empaquetada

**Files:**
- Modify: `README.md` (sección "Secretos", después de "Integración de shell")
- Modify: `tests/packaged/checklist.spec.ts`

- [ ] **Step 1: Prueba que falla.** En la app empaquetada, `whence -w termia-secreto` imprime `termia-secreto: function`.
- [ ] **Step 2:** Run: `npm run test:packaged` — Expected: FAIL solo si el archivo nuevo no viaja en la app. Si pasa de entrada, es porque `extraResources` ya copia la carpeta entera; dejarlo anotado.
- [ ] **Step 3: Escribir el README.**
  - Cómo guardar (`security` pide el valor), cargar, descargar, listar y borrar, y la llave en la pestaña.
  - El filtro del historial.
  - Claude Code sin secretos: `termia_sin_secretos` y sus límites, tal como están en el spec.
  - Que el primer acceso a un ítem creado en Acceso a Llaveros puede pedir permiso.
  - Ejemplos con `gitlab` y `GITLAB_TOKEN`.
- [ ] **Step 4:** Run: `npm run typecheck && npm test && npm run test:integration && npm run test:e2e && npm run test:packaged` — Expected: todo PASS.
- [ ] **Step 5: Commit** — `docs: secretos desde el Llavero en el README`
