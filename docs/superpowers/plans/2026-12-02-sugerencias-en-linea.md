# Sugerencias en línea: plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** mientras se escribe en una consola de TermIA aparece en texto tenue el resto probable del comando, y con el prompt vacío, lo que suele venir después del comando recién hecho. Tab (o → y Fin al final de la línea) lo acepta.

**Architecture:** todo vive en la integración de zsh de TermIA, en un archivo nuevo, `resources/shell/zsh/termia-sugerencias.zsh`, que `termia-hooks.zsh` carga.
- **El motor:** funciones puras de zsh que aprenden del historial pares «A → B» literales y con argumento, más reglas fijas.
- **El historial:** se lee con `fc -p` y una línea centinela, de forma incremental.
- **El dibujo:** `POSTDISPLAY` y `region_highlight` desde un gancho `zle-line-pre-redraw`. Tab, → y Fin se envuelven sobre lo que tenían.
- **El lado de TermIA:** solo agrega el ajuste, el archivo de marca que lo apaga y la variable de entorno que lleva su ruta a la shell.

**Tech Stack:** zsh 5.9 (ZLE), Electron 45, TypeScript, vitest (unitarias e integración con node-pty), Playwright (de punta a punta).

**Spec:** `docs/superpowers/specs/2026-12-02-sugerencias-en-linea-design.md`

## Global Constraints

- Todo el texto visible va en español, con ortografía completa.
- Todo nombre de función o variable de zsh empieza con `__termia_sug_`. Cada función empieza con `emulate -L zsh` y `setopt no_xtrace`, como las de `termia-secretos.zsh`, y no deja variables de zsh sueltas (`MATCH`, `match`, `REPLY` fuera de lo que devuelve).
- TermIA nunca modifica el `.zshrc` del usuario.
- Nunca se sugiere ni se aprende una línea que `__termia_parece_secreto` marque. Tampoco las líneas con saltos de línea. La sugerencia final se revisa con el detector antes de mostrarla.
- Un par aprendido se usa solo con 2 apariciones o más. Gana el más frecuente y, si empatan, el más reciente.
- Tab acepta solo con una sugerencia a la vista; si no, hace lo que hacía antes. → y Fin aceptan solo con el cursor al final de la línea. Aceptar nunca ejecuta.
- Las consolas de TermIA activan `INC_APPEND_HISTORY` y nunca `SHARE_HISTORY`. La flecha ↑ no cambia.
- El color del texto tenue es `fg=8`, el `brightBlack` del tema (`#5B636E`).
- Presupuesto de tiempo: aprender 2000 líneas, menos de 100 ms. Se aprenden como máximo las últimas 5000 entradas del historial.
- Las pruebas nunca leen el `~/.zsh_history` ni el `.zshrc` reales: usan carpetas personales temporales.
- Lo publicado no lleva datos personales.
- Las pruebas de punta a punta y las empaquetadas abren ventanas que roban el foco: avisarle al usuario antes de correr suites largas.

## Review Focus

1. **Pegar texto (bracketed paste), también de varias líneas, con las sugerencias encendidas:** se pega igual que hoy y no queda texto tenue mezclado. → prueba de PTY en la Task 3.
2. **Un usuario con Tab atado a su propio widget en su `.zshrc`:** sin sugerencia, Tab llama a ese widget, no a `expand-or-complete`. → prueba de PTY en la Task 3.
3. **Un historial enorme (`SAVEHIST=100000`):** abrir la consola no se demora, porque se aprenden solo las últimas 5000 entradas. → prueba en la Task 2.
4. **Eñes y tildes en lo escrito y en la sugerencia (`cd año`):** el texto tenue empieza justo después de lo escrito, sin caracteres de más ni de menos. → prueba de PTY en la Task 3.
5. **Ctrl-C con texto tenue a la vista:** la línea cortada no deja el texto tenue en la pantalla. → prueba de punta a punta en la Task 5.

---

### Task 1: El motor: aprender pares, reglas fijas y qué sugerir

**Files:**
- Create: `resources/shell/zsh/termia-sugerencias.zsh` (solo el motor en esta tarea)
- Modify: `resources/shell/zsh/termia-hooks.zsh` (cargar el archivo nuevo junto a `termia-secretos.zsh`)
- Test: `tests/integration/suggestions.test.ts` (nuevo)

**Interfaces:**
- Produces (funciones de zsh; las que devuelven algo lo dejan en `REPLY`):
  - `__termia_sug_reiniciar`: vacía el modelo.
  - `__termia_sug_aprender <línea>`: aprende una entrada del historial, en orden cronológico.
    - Guarda la línea en el arreglo `__termia_sug_lineas` (de la más vieja a la más nueva) y el par con la entrada anterior.
    - Una línea secreta o de varias líneas no se aprende y corta la cadena: no hay par a través de ella.
  - `__termia_sug_regla <comando>` → `REPLY`: la regla fija para lo que sigue a ese comando, o vacío.
  - `__termia_sug_siguiente <comando> <código>` → `REPLY`: lo que se sugiere con el prompt vacío después de ese comando, o vacío.
  - `__termia_sug_para <prefijo>` → `REPLY`: la sugerencia completa (la línea entera, no solo lo que falta) para lo escrito, o vacío. Con el prefijo vacío, devuelve `__termia_sug_proxima`.
  - `__termia_sug_proxima`: variable global con la sugerencia del prompt vacío actual. La Task 3 la llena en cada prompt.
- Estructuras (arreglos asociativos globales, `typeset -gA`):
  - pares literales: cuenta por `A$'\0'B`, mejor B por A y su cuenta;
  - plantillas: cuenta por `clave$'\0'plantilla`, mejor plantilla por clave y su cuenta. La clave son las palabras de A sin la última, unidas por un espacio. La plantilla es B con la palabra del argumento cambiada por `$'\1'`, sus palabras unidas por un espacio.

- [ ] **Step 1: Escribir las pruebas que fallan**

`tests/integration/suggestions.test.ts` corre `zsh -f -c "source '<HOOKS_FILE>'; …"` con `execFileSync`, como `secrets.test.ts:302`. Lo hace con `HOME` en una carpeta temporal. Un ayudante, `sug(script: string): string`, devuelve lo que imprima el script. Los casos:

- **Par literal con umbral:**
  - aprender `git add .`, `git commit -m x`, `ls`, `git add .`, `git commit -m y`;
  - `__termia_sug_siguiente 'git add .' 0` → `git commit -m y` (2 apariciones de A, B más reciente);
  - con una sola aparición del par → vacío.
- **Par con argumento:**
  - aprender `mkdir uno`, `cd uno`, `mkdir dos`, `cd dos`;
  - `__termia_sug_siguiente 'mkdir tres' 0` → `cd tres`;
  - `__termia_sug_siguiente 'mkdir -p tres' 0` → `cd tres`, por la regla fija: la clave `mkdir -p` no tiene plantilla aprendida.
- **Argumentos que no cuentan:** con `mkdir .` → `cd .` dos veces no hay plantilla, y `__termia_sug_siguiente 'mkdir x' 0` → `cd x`, también por la regla.
- **Las reglas fijas, una por fila del spec:**
  - `mkdir x` → `cd x`;
  - `mkdir -p a/b` → `cd a/b`;
  - `git clone https://h/o/repo.git` → `cd repo`;
  - `git clone --depth 1 https://h/o/repo` → `cd repo`;
  - `git clone https://h/o/repo.git otra` → `cd otra`;
  - `python3 -m venv .venv` → `source .venv/bin/activate`;
  - `python -m venv env` → `source env/bin/activate`;
  - `git switch -c rama` → `git push -u origin rama`;
  - `git checkout -b rama` → `git push -u origin rama`;
  - `ls` → vacío.
- **Prioridad con el prompt vacío:** el literal le gana a la plantilla, y la plantilla a la regla.
- **Código 127:** `__termia_sug_siguiente 'mkdir x' 127` → vacío.
- **Secretos:**
  - aprender `export GITLAB_TOKEN=glpat-abcdefghijklmnop` → no queda en `__termia_sug_lineas`;
  - `__termia_sug_siguiente 'export GITLAB_TOKEN=glpat-abcdefghijklmnop' 0` → vacío;
  - una plantilla `curl -H x <arg>` cuyo argumento nuevo es `glpat-…` → vacío (la sugerencia final se revisa).
- **Varias líneas:** `aprender $'echo a\necho b'` no queda en `__termia_sug_lineas` y no forma par con la línea siguiente.
- **Mientras se escribe:**
  - con `__termia_sug_proxima='cd tres'`, `__termia_sug_para 'cd t'` → `cd tres`;
  - con `__termia_sug_proxima=''` y las líneas aprendidas `ls -la` y luego `ls -l`, `__termia_sug_para 'ls'` → `ls -l` (la más reciente);
  - `__termia_sug_para 'ls -l'` → `ls -la`, porque `ls -l` no es más largo que lo escrito;
  - un prefijo con caracteres de patrón (`ls [a*`) no rompe nada y devuelve vacío.
- **La consola queda limpia:** después de llamar a las funciones, `MATCH`, `match` y `REPLY` no quedan definidos fuera de lo esperado. Es el mismo estilo de la prueba de `secrets.test.ts:174`.

- [ ] **Step 2: Correrlas y ver que fallan**

Run: `npm run test:integration -- tests/integration/suggestions.test.ts`
Expected: FAIL (las funciones no existen).

- [ ] **Step 3: Implementar el motor**

- **Las palabras** se separan con `${(z)línea}`, que respeta las comillas.
- **Una línea es «simple»** si no tiene los separadores `;`, `&&`, `||`, `|` ni `&`. Solo de una A simple, con al menos 2 palabras y una última palabra que cuenta, se aprende una plantilla.
- **No cuentan** como argumento `.`, `..`, `-`, `~` ni lo que empieza con `-`.
- **La plantilla** se aprende si alguna palabra de B es exactamente la última palabra de A.
- **Para comparar prefijos** se usa `${(b)prefijo}`, para que `*`, `[` o `?` escritos no se lean como patrón. La búsqueda en `__termia_sug_lineas` usa el subíndice `(R)`, que devuelve la coincidencia más nueva.
- **Las reglas de `git clone`** saltan las opciones y, para `-b`, `--branch`, `--depth`, `-o`, `--origin`, `-c`, `--config`, `-j` y `--jobs`, también el valor que las sigue.
- **En `termia-hooks.zsh`,** el archivo nuevo se carga con la misma línea con que hoy se carga `termia-secretos.zsh`, justo después.

- [ ] **Step 4: Correr las pruebas y ver que pasan**

Run: `npm run test:integration -- tests/integration/suggestions.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add resources/shell/zsh/termia-sugerencias.zsh resources/shell/zsh/termia-hooks.zsh tests/integration/suggestions.test.ts
git commit -m "feat: el motor de las sugerencias en línea: pares del historial y reglas fijas"
```

---

### Task 2: Aprender del archivo de historial, entre consolas

**Files:**
- Modify: `resources/shell/zsh/termia-sugerencias.zsh`
- Test: `tests/integration/suggestions.test.ts`

**Interfaces:**
- Consumes: `__termia_sug_aprender` y `__termia_sug_reiniciar` (Task 1).
- Produces:
  - `__termia_sug_leer_historial`: aprende lo nuevo de `$HISTFILE`. No hace nada si el tamaño y la fecha del archivo no cambiaron desde la última lectura. Usa `zstat` de `zsh/stat`.
  - `setopt inc_append_history` al cargar el archivo, siempre.

- [ ] **Step 1: Escribir las pruebas que fallan**

- **Eñes y tildes:**
  - un historial escrito por el propio zsh (`zsh -f -i -c 'HISTFILE=…; SAVEHIST=100; print -s "mkdir año"; print -s "cd año"; …; fc -W'`) con `mkdir año`, `cd año`, `mkdir más`, `cd más`;
  - tras `__termia_sug_leer_historial`, `__termia_sug_siguiente 'mkdir ñandú' 0` → `cd ñandú`.
- **La última entrada también se lee:** con `ls -la` como última línea del archivo, `__termia_sug_para 'ls'` → `ls -la`.
- **Incremental:**
  - leer, agregar 2 líneas al archivo con `print -r >>` y leer de nuevo: se aprenden solo esas 2;
  - el conteo de un par que ya estaba sube una vez, no dos.
- **Archivo recortado o reescrito** (con menos entradas que las leídas, o con otra entrada en la posición de la última leída): se reaprende desde cero, sin contar doble.
- **Sin cambios** (mismo tamaño y fecha): no se vuelve a leer. Se prueba con un archivo que no se puede leer de nuevo sin que se note.
- **El historial de la consola y el archivo no cambian:** después de leer, `$history` de la shell sigue igual y el archivo conserva su `cksum`.
- **Una entrada de varias líneas en el medio** no se aprende, y la entrada que la sigue sí.
- **`$HISTFILE` vacío o inexistente:** no falla y no aprende nada.
- **Tiempo (Review Focus 3):**
  - con 2000 líneas variadas, la primera lectura tarda menos de 100 ms, medido con `$EPOCHREALTIME` dentro de zsh;
  - con 20 000 líneas, se aprenden solo las últimas 5000 (`${#__termia_sug_lineas} <= 5000`) y la lectura tarda menos de 250 ms.
- **`inc_append_history`:** una zsh interactiva que carga la integración tiene `[[ -o inc_append_history ]]` verdadero y `[[ -o share_history ]]` falso.

- [ ] **Step 2: Correrlas y ver que fallan**

Run: `npm run test:integration -- tests/integration/suggestions.test.ts`
Expected: FAIL en los casos nuevos.

- [ ] **Step 3: Implementar**

La lectura sigue este orden:
1. Dentro de una función, `fc -p -a "$HISTFILE" <tope> 0`. El `0` como `savehist` hace que al salir no se reescriba el archivo, y `-a` restaura solo el historial de la consola.
2. Inmediatamente después, `print -s -- <centinela>`: sin esa línea, la entrada más nueva del archivo queda como evento actual y no aparece en `$history`.
3. Se recorren las entradas con `for n in ${(on)${(k)history}}`, saltando la centinela.

Lo comprobó un experimento con zsh 5.9 el 2026-12-02. Se guardan, en variables globales, la cantidad de entradas aprendidas del archivo y el texto de la última, para detectar un recorte. Si el archivo trae más de 5000 entradas, se aprenden solo las últimas 5000.

- [ ] **Step 4: Correr las pruebas y ver que pasan**

Run: `npm run test:integration -- tests/integration/suggestions.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add resources/shell/zsh/termia-sugerencias.zsh tests/integration/suggestions.test.ts
git commit -m "feat: las sugerencias aprenden del historial de todas las consolas, que se escribe al momento"
```

---

### Task 3: El texto tenue y las teclas (ZLE)

**Files:**
- Modify: `resources/shell/zsh/termia-sugerencias.zsh`
- Modify: `resources/shell/zsh/termia-hooks.zsh` (guardar el código de salida en `__termia_codigo` y llamar a `__termia_sug_activar`)
- Modify: `tests/integration/helpers.ts` (agregar `interactiveShell`)
- Test: `tests/integration/suggestionsZle.test.ts` (nuevo)

**Interfaces:**
- Consumes: el motor (Tasks 1 y 2).
- Produces:
  - `__termia_sug_activar`: se llama desde `termia-hooks.zsh` solo si `[[ -o interactive && -o zle ]]`. No hace nada si ya hay un plugin de sugerencias: `(( ${+widgets[autosuggest-accept]} || ${+functions[_zsh_autosuggest_start]} ))`.
  - `typeset -g __termia_codigo`: el código del último comando. Lo deja `__termia_precmd` antes que nada.
  - La variable de entorno `TERMIA_SUGERENCIAS_APAGADAS` (la ruta de un archivo de marca) se copia, al cargar el archivo, a la variable de shell `__termia_sug_apagadas`, sin exportar, y se borra del entorno. Si ese archivo existe, no hay sugerencias. Se revisa en cada prompt.
  - En `tests/integration/helpers.ts`:

```ts
export interface InteractiveShell {
  write(data: string): void
  // Espera hasta que la salida (desde `from`) cumpla `re`; devuelve la salida desde `from`.
  waitFor(re: RegExp, from?: number, ms?: number): Promise<string>
  // Cuántos caracteres de salida van: sirve como `from` para la próxima espera.
  mark(): number
  close(): void
}
export function interactiveShell(home: string, opts?: { env?: Record<string, string>; cwd?: string }): InteractiveShell
// Quita las secuencias de escape (CSI, OSC) para comparar texto.
export function stripAnsi(s: string): string
```

- [ ] **Step 1: Escribir las pruebas que fallan**

En `suggestionsZle.test.ts`, con `interactiveShell` sobre `makeFixtureHome()`. Se espera cada prompt por la marca `\x1b]133;A;`.

- `mkdir x` + Enter → la salida después del prompt siguiente contiene un SGR tenue (`/\x1b\[(90|38;5;8)m/`) y, sin escapes, `cd x`;
- Tab y luego Enter, y `pwd` + Enter → la salida contiene `<home>/x`;
- en un prompt nuevo, sin comando previo, `cat archivo-u` + Tab completa a `archivo-unico.txt` (el archivo existe en la carpeta), y Enter muestra su contenido;
- `echo abc`, ← ←, →, `Z` y Enter → la salida contiene `abZc`: → con el cursor en medio solo mueve;
- → al final con texto tenue (después de `mkdir y`, → y Enter, y después `pwd`) → `<home>/y`. Lo mismo con Fin (`\x1b[F` y `\x1bOF`);
- ↑ después de un comando: lo que trae el historial no muestra texto tenue (no aparece el SGR tenue después del redibujo);
- con `TERMIA_SUGERENCIAS_APAGADAS` apuntando a un archivo que existe: después de `mkdir z` no hay SGR tenue, y Tab completa;
- con un `.zshrc` del usuario que define un widget `mi-tab` (que escribe `TAB-PROPIO` con `zle -M`) y lo ata a `^I` → Tab sin sugerencia muestra `TAB-PROPIO` (**Review Focus 2**);
- con un `.zshrc` que define el widget `autosuggest-accept` → `__termia_sug_activar` no hace nada: después de `mkdir w` no hay SGR tenue;
- en otra zsh con la misma carpeta personal: después de que la primera corrió `echo desde-otra`, en la segunda un Enter vacío y luego `echo des` → el texto tenue `de-otra` aparece (cruce de consolas);
- **(Review Focus 4)** después de `mkdir año` + Enter, escribir `cd a` → el texto tenue es exactamente `ño`: sin escapes, la línea termina en `cd año`, sin `ñ` doble ni letras de menos;
- **(Review Focus 1)** con las sugerencias encendidas, pegar con bracketed paste (`\x1b[200~echo uno\necho dos\x1b[201~`) y Enter → la salida contiene `uno` y `dos`, como sin sugerencias;
- `vared` de una variable (`x=hola; vared x`) no muestra texto tenue mientras se edita.

- [ ] **Step 2: Correrlas y ver que fallan**

Run: `npm run test:integration -- tests/integration/suggestionsZle.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implementar**

- **`__termia_sug_activar`:**
  - registra con `add-zle-hook-widget` los ganchos `line-init`, `line-pre-redraw` y `line-finish`;
  - agrega `__termia_sug_precmd` al final de `precmd_functions` y `__termia_sug_preexec` al final de `preexec_functions`;
  - envuelve Tab, → y Fin. Para cada secuencia (`^I`; `^[[C` y `^[OC`; `^[[F` y `^[OF`) lee con `bindkey -M main` el widget que tenía y crea un widget propio que, sin sugerencia aplicable, llama a ese con `zle <widget>`;
  - envuelve también `accept-line`, en `^M` y `^J`, para borrar el texto tenue antes del redibujo final.
- **`__termia_sug_preexec`** guarda `$1` en `__termia_sug_ultimo`.
- **`__termia_sug_precmd`:**
  1. lee el historial (`__termia_sug_leer_historial`);
  2. calcula `__termia_sug_proxima` con `__termia_sug_siguiente "$__termia_sug_ultimo" "$__termia_codigo"`, solo si en esta vuelta corrió un comando. Si no corrió ninguno (Enter vacío), conserva la anterior;
  3. revisa el archivo de marca.
- **`line-pre-redraw`** no muestra nada en estos casos:
  - el archivo de marca existe;
  - `$CONTEXT` no es `start`;
  - se está recorriendo el historial (`$HISTNO != $HISTCMD`);
  - el cursor no está al final (`CURSOR != ${#BUFFER}`).

  En los demás, `__termia_sug_para "$BUFFER"` y `POSTDISPLAY=${REPLY#$BUFFER}`, con una entrada en `region_highlight` de `${#BUFFER}` a `${#BUFFER}+${#POSTDISPLAY}` con `fg=8 memo=termia-sug`. Antes se quita la entrada anterior con ese `memo`. Si `BUFFER` no cambió desde la última vez, no se recalcula.
- **`line-finish`** y el envoltorio de `accept-line` vacían `POSTDISPLAY` y quitan la entrada con el `memo`.
- **Aceptar** hace `BUFFER+=$POSTDISPLAY`, `CURSOR=${#BUFFER}` y vacía `POSTDISPLAY`.
- **En `termia-hooks.zsh`,** `__termia_precmd` deja `typeset -g __termia_codigo=$ret`, y al final se llama a `__termia_sug_activar` bajo la condición de interactiva con zle.

- [ ] **Step 4: Correr las pruebas, y la integración completa**

Run: `npm run test:integration`
Expected: todas pasan (157 de antes más las nuevas). Si una prueba anterior se rompe por el texto tenue, se corrige la causa en la integración, no la prueba, salvo que la prueba dependiera de una salida exacta que ahora legítimamente cambia. En ese caso, va un ruling.

- [ ] **Step 5: Commit**

```bash
git add resources/shell/zsh/termia-sugerencias.zsh resources/shell/zsh/termia-hooks.zsh tests/integration/helpers.ts tests/integration/suggestionsZle.test.ts
git commit -m "feat: el texto tenue de las sugerencias, con Tab, → y Fin para aceptarlas"
```

---

### Task 4: El interruptor en Configuración

**Files:**
- Modify: `src/shared/settings.ts` (agregar `inlineSuggestions: boolean`, por omisión `true`)
- Modify: `src/main/pty/shellEnv.ts` (opción `suggestionsOffFile?: string` → `env.TERMIA_SUGERENCIAS_APAGADAS`, solo para zsh)
- Modify: `src/main/settings/applyMainSettings.ts` (efecto `setSuggestions(on: boolean)`)
- Modify: `src/main/index.ts` (la ruta `join(userData, 'sugerencias-apagadas')`, el efecto y el `envFor`)
- Modify: `src/renderer/src/components/settings/SettingsView.tsx`
- Test: `tests/unit/settings.test.ts`, `tests/unit/shellEnv.test.ts`, `tests/unit/settingsEffects.test.ts`

**Interfaces:**
- Consumes: `__termia_sug_apagadas` y la variable de entorno (Task 3).
- Produces: `Settings.inlineSuggestions` y `MainEffects.setSuggestions(on: boolean)`.

- [ ] **Step 1: Escribir las pruebas que fallan**

- `DEFAULT_SETTINGS.inlineSuggestions === true` e `isValidSetting('inlineSuggestions', 1) === false`.
- `buildShellEnv({ …, shell: '/bin/zsh', suggestionsOffFile: '/d/sugerencias-apagadas' }).env.TERMIA_SUGERENCIAS_APAGADAS === '/d/sugerencias-apagadas'`. Con `/bin/bash`, no está.
- `applyMainSettings`:
  - al arrancar llama a `setSuggestions(true)`, así que `calls` termina con `'sugerencias true'`;
  - después, solo cuando cambia: `{ inlineSuggestions: false }` → `['sugerencias false']`;
  - actualizar las expectativas existentes de «al arrancar aplica todo».

- [ ] **Step 2: Correrlas y ver que fallan**

Run: `npm test -- tests/unit/settings.test.ts tests/unit/shellEnv.test.ts tests/unit/settingsEffects.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implementar**

- **En `index.ts`,** `setSuggestions(on)` borra el archivo de marca (`rmSync(…, { force: true })`) si `on`, o lo escribe vacío si no. `envFor` le pasa la ruta a `buildShellEnv` en cada consola.
- **En `SettingsView`,** dentro de la sección «Terminal», después de «Cursor que parpadea», va un `SwitchRow` `inlineSuggestions`:
  - texto: «Sugerencias en línea»;
  - ayuda: «El resto probable del comando, en texto tenue. Tab o → lo aceptan.»

- [ ] **Step 4: Correr las pruebas, los tipos y la suite unitaria**

Run: `npm test && npm run typecheck`
Expected: todas pasan, sin errores de tipos.

- [ ] **Step 5: Commit**

```bash
git add src/shared/settings.ts src/main/pty/shellEnv.ts src/main/settings/applyMainSettings.ts src/main/index.ts src/renderer/src/components/settings/SettingsView.tsx tests/unit/settings.test.ts tests/unit/shellEnv.test.ts tests/unit/settingsEffects.test.ts
git commit -m "feat: el interruptor «Sugerencias en línea» en Configuración, al instante en todas las consolas"
```

---

### Task 5: De punta a punta en TermIA

**Files:**
- Create: `tests/e2e/suggestions.spec.ts`
- Modify, si hace falta: las pruebas de punta a punta que se rompan por el texto tenue

**Interfaces:**
- Consumes: todo lo anterior, por la app compilada; `launchApp`, `typeInConsole`, `ACTIVE_ROWS` y `clickMenu` de `tests/e2e/helpers.ts`.

- [ ] **Step 1: Escribir las pruebas**

1. «después de mkdir, Tab acepta cd y Enter lo corre»:
   - `mkdir carpeta1\n` → `ACTIVE_ROWS` contiene `cd carpeta1`;
   - `Tab` y `Enter` → la pestaña activa contiene `carpeta1`.
2. «Enter con el prompt vacío no deja el texto tenue en la pantalla»:
   - después de `mkdir otra\n`, Enter con el prompt vacío;
   - el texto de `ACTIVE_ROWS` tiene `cd otra` una sola vez (el del prompt nuevo), no dos.
3. **(Review Focus 5)** «Ctrl-C con texto tenue no lo deja en la pantalla»:
   - después de `mkdir tres\n`, escribir `cd`, que muestra ` tres` en tenue;
   - `Ctrl-C` → el texto de `ACTIVE_ROWS` tiene `cd tres` como mucho una vez: la del prompt nuevo, si aparece.
4. «el interruptor apaga las sugerencias en la consola ya abierta»:
   - abrir Configuración (`clickMenu(app, 'settings')`) y apagar `inlineSuggestions`;
   - volver a la consola, Enter (prompt nuevo) y `mkdir cuatro\n` → `ACTIVE_ROWS` no contiene `cd cuatro`.

- [ ] **Step 2: Compilar y correr**

Avisarle antes al usuario que se abren ventanas de prueba.
Run: `npm run build && ./node_modules/.bin/playwright test tests/e2e/suggestions.spec.ts`
Expected: 4 passed.

- [ ] **Step 3: La suite de punta a punta completa**

Run: `./node_modules/.bin/playwright test`
Expected: todas pasan (183 de antes más las 4 nuevas). Si una prueba anterior falla porque ahora aparece texto tenue en `ACTIVE_ROWS`, se ajusta lo que espera, con un ruling por cada una. Si falla porque la integración se comporta mal, se arregla la integración.

- [ ] **Step 4: Commit**

```bash
git add tests/e2e/suggestions.spec.ts
git commit -m "test: las sugerencias en línea en TermIA: Tab, Enter, Ctrl-C y el interruptor"
```
