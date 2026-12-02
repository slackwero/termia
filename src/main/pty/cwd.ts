import { stat } from 'node:fs/promises'

const TIMEOUT_MS = 1000

export async function isDirectory(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isDirectory()
  } catch {
    return false
  }
}

// Una comprobación de disco (¿existe esta carpeta o este archivo?) con tiempo
// límite: un disco de red que no responde cuenta como que no existe.
export async function checkWithin(check: (path: string) => Promise<boolean>, path: string, timeoutMs = TIMEOUT_MS): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<boolean>((resolve) => {
    timer = setTimeout(() => resolve(false), timeoutMs)
  })
  return Promise.race([check(path).catch(() => false), timeout]).finally(() => clearTimeout(timer))
}

// La carpeta donde arranca una consola: la pedida si existe, si no la personal.
// Asíncrona y con tiempo límite: un disco de red que no responde no puede
// bloquear el proceso principal ni demorar la consola más de un segundo.
export async function resolveCwd(o: {
  cwd: string | undefined
  home: string
  isDirectory: (path: string) => Promise<boolean>
  timeoutMs?: number
}): Promise<string> {
  if (!o.cwd) return o.home
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<boolean>((resolve) => {
    timer = setTimeout(() => resolve(false), o.timeoutMs ?? TIMEOUT_MS)
  })
  const ok = await Promise.race([o.isDirectory(o.cwd).catch(() => false), timeout]).finally(() => clearTimeout(timer))
  return ok ? o.cwd : o.home
}
