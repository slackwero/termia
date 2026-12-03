import * as pty from 'node-pty'
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { buildShellEnv } from '../../src/main/pty/shellEnv'

export const INTEGRATION_DIR = resolve(__dirname, '../../resources/shell/zsh')

export const HOOKS_FILE = join(INTEGRATION_DIR, 'termia-hooks.zsh')

// El nonce que reciben las consolas de prueba. Las marcas lo llevan al final.
export const NONCE = 'n0nce5eguro'

// Una carpeta personal falsa con configuración de zsh propia: define variables,
// su propio precmd, su PS1 y un alias, como haría un usuario real. `files`
// reemplaza o agrega archivos (rutas relativas a la carpeta personal).
export function makeFixtureHome(files: Record<string, string> = {}): string {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'termia-zsh-')))
  const all: Record<string, string> = {
    '.zshenv': 'export FIXTURE_ENV=1\n',
    '.zprofile': "path+=('/opt/fixture/bin')\n",
    '.zshrc': "PS1='fixture> '\nprecmd() { FIXTURE_PRECMD=1 }\nalias ll='echo alias-ok'\n",
    ...files
  }
  for (const [rel, content] of Object.entries(all)) {
    mkdirSync(dirname(join(home, rel)), { recursive: true })
    writeFileSync(join(home, rel), content)
  }
  return home
}

const PROMPT_MARK = '\x1b]133;A;'

function count(haystack: string, needle: string): number {
  return haystack.split(needle).length - 1
}

// Una respuesta a una pregunta que hace un comando a mitad de camino: cuando
// `prompt` aparece en la salida, se escribe `reply` tal cual, sin Enter.
export interface ShellAnswer {
  prompt: string
  reply: string
}

// Lanza zsh con la integración de TermIA, escribe cada línea cuando aparece un
// prompt nuevo y devuelve toda la salida cuando la shell termina. Las
// respuestas se usan una vez cada una, en orden.
export function runShell(
  home: string,
  lines: string[],
  cwd = home,
  answers: ShellAnswer[] = [],
  // Recibe el entorno con que se lanza la shell (lo que vería `ps -E`).
  onLaunch?: (env: Record<string, string>) => void
): Promise<string> {
  const { file, args, env } = buildShellEnv({
    baseEnv: { HOME: home, USER: process.env.USER, PATH: '/usr/bin:/bin:/usr/sbin:/sbin' },
    shell: '/bin/zsh',
    integrationDir: INTEGRATION_DIR,
    systemLocale: 'es-CL',
    home,
    nonce: NONCE
  })
  onLaunch?.(env)
  return new Promise((resolvePromise, reject) => {
    const proc = pty.spawn(file, args, { name: 'xterm-256color', cols: 120, rows: 30, cwd, env })
    let out = ''
    let sent = 0
    let answered = 0
    let searchFrom = 0
    const timer = setTimeout(() => {
      proc.kill()
      reject(new Error(`zsh no terminó a tiempo. Salida:\n${JSON.stringify(out)}`))
    }, 10_000)
    proc.onData((data) => {
      out += data
      while (sent < lines.length && count(out, PROMPT_MARK) > sent) {
        proc.write(`${lines[sent]}\r`)
        sent += 1
      }
      while (answered < answers.length) {
        const answer = answers[answered]!
        const at = out.indexOf(answer.prompt, searchFrom)
        if (at === -1) break
        proc.write(answer.reply)
        searchFrom = at + answer.prompt.length
        answered += 1
      }
    })
    proc.onExit(() => {
      clearTimeout(timer)
      resolvePromise(out)
    })
  })
}

// Una zsh con la integración de TermIA en un PTY, para escribirle de a poco y
// esperar lo que muestra (teclas, redibujos, texto tenue).
export interface InteractiveShell {
  write(data: string): void
  // Espera hasta que la salida (desde `from`) cumpla `re`; devuelve la salida desde `from`.
  waitFor(re: RegExp, from?: number, ms?: number): Promise<string>
  // Cuántos caracteres de salida van: sirve como `from` para la próxima espera.
  mark(): number
  close(): void
}

export function interactiveShell(home: string, opts: { env?: Record<string, string>; cwd?: string } = {}): InteractiveShell {
  const { file, args, env } = buildShellEnv({
    // Como en una consola real, con la carpeta temporal privada que macOS le da a cada app.
    baseEnv: { HOME: home, USER: process.env.USER, PATH: '/usr/bin:/bin:/usr/sbin:/sbin', TMPDIR: tmpdir(), ...opts.env },
    shell: '/bin/zsh',
    integrationDir: INTEGRATION_DIR,
    systemLocale: 'es-CL',
    home,
    nonce: NONCE
  })
  const proc = pty.spawn(file, args, { name: 'xterm-256color', cols: 120, rows: 30, cwd: opts.cwd ?? home, env })
  let out = ''
  let exited = false
  const waiters = new Set<() => void>()
  proc.onData((data) => {
    out += data
    for (const w of [...waiters]) w()
  })
  proc.onExit(() => {
    exited = true
    for (const w of [...waiters]) w()
  })
  return {
    write: (data) => proc.write(data),
    mark: () => out.length,
    waitFor: (re, from = 0, ms = 5000) =>
      new Promise((resolvePromise, reject) => {
        const check = (): void => {
          const slice = out.slice(from)
          if (re.test(slice)) {
            done()
            resolvePromise(slice)
          } else if (exited) {
            done()
            reject(new Error(`zsh terminó sin mostrar ${re}. Salida:\n${JSON.stringify(slice)}`))
          }
        }
        const timer = setTimeout(() => {
          done()
          reject(new Error(`No apareció ${re} a tiempo. Salida:\n${JSON.stringify(out.slice(from))}`))
        }, ms)
        const done = (): void => {
          clearTimeout(timer)
          waiters.delete(check)
        }
        waiters.add(check)
        check()
      }),
    close: () => {
      if (!exited) proc.kill()
    }
  }
}

// Quita las secuencias de escape (CSI, OSC y las de dos caracteres) para
// comparar texto.
export function stripAnsi(s: string): string {
  return s
    .replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, '')
    .replace(/\x1b\[[0-9;?<>=!]*[ -/]*[@-~]/g, '')
    .replace(/\x1b[()][0-9A-Za-z]/g, '')
    .replace(/\x1b[=>78DEHMNOZc]/g, '')
}

// Lo que queda en una pantalla de `cols` × `rows` después de mostrar `s`. Es
// un emulador mínimo: entiende lo que manda zsh (texto, \r, \n, \b, mover el
// cursor, borrar, insertar y quitar caracteres, y el color). Cada fila sale sin
// los espacios del final, con el texto tenue (fg=8) entre ⟦ y ⟧.
export interface Pantalla {
  filas: string[]
  cursor: { fila: number; col: number }
}

export function pantalla(s: string, cols = 120, rows = 30): Pantalla {
  interface Celda {
    c: string
    t: boolean
  }
  const vacia = (): Celda => ({ c: ' ', t: false })
  const filaVacia = (): Celda[] => Array.from({ length: cols }, vacia)
  const grid: Celda[][] = Array.from({ length: rows }, filaVacia)
  let r = 0
  let c = 0
  let tenue = false
  // Escribir en la última columna deja el salto de línea pendiente (como xterm).
  let pendiente = false
  const bajar = (): void => {
    if (r === rows - 1) {
      grid.shift()
      grid.push(filaVacia())
    } else r += 1
  }
  const fila = (): Celda[] => grid[r]!
  const cps = Array.from(s)
  let i = 0
  while (i < cps.length) {
    const ch = cps[i]!
    if (ch === '\x1b') {
      const next = cps[i + 1]
      if (next === '[') {
        let j = i + 2
        let params = ''
        while (j < cps.length && !/[@-~]/.test(cps[j]!)) params += cps[j++]
        const final = cps[j]
        i = j + 1
        const nums = params.replace(/^[?>=]/, '').split(';')
        const n = Math.max(1, Number(nums[0]) || 1)
        switch (final) {
          case 'm':
            for (let k = 0; k < nums.length; k++) {
              const p = nums[k] === '' ? 0 : Number(nums[k])
              if (p === 90) tenue = true
              else if (p === 0 || p === 39 || (p >= 30 && p <= 37) || (p >= 91 && p <= 97)) tenue = false
              else if (p === 38) {
                tenue = nums[k + 1] === '5' && nums[k + 2] === '8'
                k += nums[k + 1] === '5' ? 2 : 4
              }
            }
            break
          case 'A':
            r = Math.max(0, r - n)
            break
          case 'B':
            r = Math.min(rows - 1, r + n)
            break
          case 'C':
            c = Math.min(cols - 1, c + n)
            break
          case 'D':
            c = Math.max(0, c - n)
            break
          case 'G':
            c = Math.min(cols - 1, n - 1)
            break
          case 'H':
          case 'f':
            r = Math.min(rows - 1, n - 1)
            c = Math.min(cols - 1, Math.max(1, Number(nums[1]) || 1) - 1)
            break
          case 'K': {
            const modo = Number(nums[0]) || 0
            const [desde, hasta] = modo === 0 ? [c, cols] : modo === 1 ? [0, c + 1] : [0, cols]
            for (let k = desde; k < hasta; k++) fila()[k] = vacia()
            break
          }
          case 'J': {
            const modo = Number(nums[0]) || 0
            if (modo === 0) {
              for (let k = c; k < cols; k++) fila()[k] = vacia()
              for (let f = r + 1; f < rows; f++) grid[f] = filaVacia()
            } else if (modo === 2) for (let f = 0; f < rows; f++) grid[f] = filaVacia()
            break
          }
          case 'P':
            fila().splice(c, n)
            while (fila().length < cols) fila().push(vacia())
            break
          case '@':
            fila().splice(c, 0, ...Array.from({ length: n }, vacia))
            fila().length = cols
            break
          case 'X':
            for (let k = c; k < Math.min(cols, c + n); k++) fila()[k] = vacia()
            break
        }
        if ('ABCDGHf'.includes(final ?? '')) pendiente = false
        continue
      }
      if (next === ']') {
        let j = i + 2
        while (j < cps.length && cps[j] !== '\x07' && !(cps[j] === '\x1b' && cps[j + 1] === '\\')) j++
        i = cps[j] === '\x07' ? j + 1 : j + 2
        continue
      }
      i += next === '(' || next === ')' ? 3 : 2
      continue
    }
    i += 1
    if (ch === '\r') {
      c = 0
      pendiente = false
    } else if (ch === '\n') {
      bajar()
      pendiente = false
    } else if (ch === '\b') {
      c = Math.max(0, c - 1)
      pendiente = false
    } else if (ch === '\t') {
      c = Math.min(cols - 1, (Math.floor(c / 8) + 1) * 8)
    } else if (ch >= ' ' && ch !== '\x7f') {
      if (pendiente) {
        c = 0
        bajar()
        pendiente = false
      }
      fila()[c] = { c: ch, t: tenue }
      if (c === cols - 1) pendiente = true
      else c += 1
    }
  }
  const filas = grid.map((celdas) => {
    let txt = ''
    let dentro = false
    for (const cel of celdas) {
      if (cel.t !== dentro) {
        txt += cel.t ? '⟦' : '⟧'
        dentro = cel.t
      }
      txt += cel.c
    }
    if (dentro) txt += '⟧'
    return txt.replace(/ +$/, '')
  })
  return { filas, cursor: { fila: r, col: c } }
}

export function osc7Payloads(out: string): string[] {
  return [...out.matchAll(/\x1b\]7;([^\x07]*)\x07/g)].map((m) => m[1] ?? '')
}

export function osc633Payloads(out: string): string[] {
  return [...out.matchAll(/\x1b\]633;([^\x07]*)\x07/g)].map((m) => m[1] ?? '')
}
