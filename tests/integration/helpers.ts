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

export function osc7Payloads(out: string): string[] {
  return [...out.matchAll(/\x1b\]7;([^\x07]*)\x07/g)].map((m) => m[1] ?? '')
}

export function osc633Payloads(out: string): string[] {
  return [...out.matchAll(/\x1b\]633;([^\x07]*)\x07/g)].map((m) => m[1] ?? '')
}
