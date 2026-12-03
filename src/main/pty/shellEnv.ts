import { existsSync } from 'node:fs'
import { basename, join } from 'node:path'
import { deriveLang, FALLBACK_LANG } from '../../shared/locale'
import { writeNonceFile } from './nonceFile'

export interface ShellEnvOptions {
  baseEnv: NodeJS.ProcessEnv
  shell: string
  integrationDir: string
  systemLocale: string | undefined
  home: string
  // Identifica las marcas de esta consola: una salida ajena no lo conoce. No
  // viaja en el entorno: se deja en un archivo de un solo uso (ver nonceFile.ts).
  nonce?: string
  // ¿Está instalado este idioma («es_CL.UTF-8»)? Por omisión, en /usr/share/locale.
  localeExists?: (name: string) => boolean
  // El archivo de marca que apaga las sugerencias en línea: si existe, zsh no
  // las muestra. Lo revisa en cada prompt, así el ajuste llega también a las
  // consolas abiertas.
  suggestionsOffFile?: string
}

const localeInstalled = (name: string): boolean => existsSync(join('/usr/share/locale', name))

export interface ShellLaunch {
  file: string
  args: string[]
  env: Record<string, string>
}

// Arma cómo se lanza la shell de una consola. Siempre como shell de login, para
// que cargue el PATH de /etc/zprofile y de los archivos del usuario aunque la
// app se haya abierto desde el Dock. En zsh, ZDOTDIR apunta a la integración
// de TermIA, que carga los archivos del usuario sin modificarlos.
export function buildShellEnv(o: ShellEnvOptions): ShellLaunch {
  const env: Record<string, string> = {}
  for (const [key, value] of Object.entries(o.baseEnv)) {
    if (value !== undefined) env[key] = value
  }
  env.TERM = 'xterm-256color'
  env.COLORTERM = 'truecolor'
  env.TERM_PROGRAM = 'TermIA'
  if (!env.LANG) {
    env.LANG = deriveLang(o.systemLocale)
    // macOS no trae todos los idiomas (es_CL.UTF-8, por ejemplo). Con uno que no
    // existe, la shell queda en «C» y zsh mide mal las eñes y tildes: el cursor
    // se corre. Solo LC_CTYPE pasa a uno instalado; fechas, números e idioma
    // quedan como estaban.
    if (!env.LC_ALL && !env.LC_CTYPE && !(o.localeExists ?? localeInstalled)(env.LANG)) env.LC_CTYPE = FALLBACK_LANG
  }
  if (basename(o.shell) === 'zsh') {
    env.TERMIA_USER_ZDOTDIR = env.ZDOTDIR ?? o.home
    env.ZDOTDIR = o.integrationDir
    if (o.nonce) env.TERMIA_NONCE_FILE = writeNonceFile(o.nonce)
    if (o.suggestionsOffFile) env.TERMIA_SUGERENCIAS_APAGADAS = o.suggestionsOffFile
  }
  return { file: o.shell, args: ['-l'], env }
}

// Variables que no pasan a las consolas:
// - las internas de Electron y de TermIA: una ELECTRON_RUN_AS_NODE que se
//   colara, por ejemplo, rompería las apps de Electron abiertas desde la consola;
// - las marcas de una sesión de Claude Code que haya lanzado TermIA: el Claude
//   Code de una consola se creería subsesión de esa otra (sin transcripción y
//   con su token de mensajería).
const INHERITED_BLOCKLIST = /^(ELECTRON_|TERMIA_|CLAUDECODE$|CLAUDE_)/

export function childBaseEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const out: NodeJS.ProcessEnv = {}
  for (const [key, value] of Object.entries(env)) {
    if (value === undefined || INHERITED_BLOCKLIST.test(key)) continue
    out[key] = value
  }
  return out
}

export function integrationDir(o: { isPackaged: boolean; appPath: string; resourcesPath: string }): string {
  return o.isPackaged ? join(o.resourcesPath, 'shell', 'zsh') : join(o.appPath, 'resources', 'shell', 'zsh')
}
