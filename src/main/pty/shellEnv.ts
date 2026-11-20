import { basename, join } from 'node:path'
import { deriveLang } from '../../shared/locale'

export interface ShellEnvOptions {
  baseEnv: NodeJS.ProcessEnv
  shell: string
  integrationDir: string
  systemLocale: string | undefined
  home: string
}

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
  if (!env.LANG) env.LANG = deriveLang(o.systemLocale)
  if (basename(o.shell) === 'zsh') {
    env.TERMIA_USER_ZDOTDIR = env.ZDOTDIR ?? o.home
    env.ZDOTDIR = o.integrationDir
  }
  return { file: o.shell, args: ['-l'], env }
}

export function integrationDir(o: { isPackaged: boolean; appPath: string; resourcesPath: string }): string {
  return o.isPackaged ? join(o.resourcesPath, 'shell', 'zsh') : join(o.appPath, 'resources', 'shell', 'zsh')
}
