import { watch, type FSWatcher } from 'node:fs'
import { readFile, stat } from 'node:fs/promises'
import { basename, dirname } from 'node:path'
import { mergeLimits, NO_LIMITS, parseLimits, settleResets, type LimitsSnapshot } from '../../shared/limits'

const MAX_BYTES = 1_000_000

// Vigila el archivo donde la statusline del usuario guarda el JSON de Claude
// Code. Mira la carpeta, porque el archivo puede no existir todavía, y además
// revisa cada cierto tiempo por si el aviso del sistema falla. Esa revisión
// también pone en 0 % una ventana apenas pasa su hora de reinicio.
export class ClaudeLimitsWatcher {
  private watcher: FSWatcher | null = null
  private timer: ReturnType<typeof setInterval> | null = null
  private last: LimitsSnapshot = NO_LIMITS
  private lastKey = JSON.stringify(NO_LIMITS)

  constructor(
    private readonly file: string,
    private readonly onChange: (s: LimitsSnapshot) => void,
    private readonly pollMs = 10_000,
    private readonly now: () => number = Date.now
  ) {}

  start(): void {
    try {
      this.watcher = watch(dirname(this.file), (_event, name) => {
        if (name === basename(this.file)) void this.check()
      })
      this.watcher.on('error', () => {
        // Sigue la revisión periódica.
      })
    } catch {
      // Sin la carpeta todavía: queda la revisión periódica.
    }
    this.timer = setInterval(() => void this.check(), this.pollMs)
    void this.check()
  }

  stop(): void {
    this.watcher?.close()
    this.watcher = null
    if (this.timer) clearInterval(this.timer)
    this.timer = null
  }

  current(): LimitsSnapshot {
    return this.last
  }

  private async read(): Promise<LimitsSnapshot> {
    try {
      const info = await stat(this.file)
      if (info.size > MAX_BYTES) return NO_LIMITS
      return parseLimits(await readFile(this.file, 'utf8'), info.mtimeMs)
    } catch {
      return NO_LIMITS
    }
  }

  private async check(): Promise<void> {
    const snapshot = settleResets(mergeLimits(this.last, await this.read()), this.now())
    const key = JSON.stringify(snapshot)
    if (key === this.lastKey) return
    this.last = snapshot
    this.lastKey = key
    this.onChange(snapshot)
  }
}
