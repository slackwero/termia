// Una sesión guardada de Claude Code (`~/.claude/projects/<carpeta>/<uuid>.jsonl`).
export interface ClaudeSession {
  id: string // UUID, el nombre del archivo
  title: string // ai-title, si no last-prompt, si no 'Sesión sin título'
  cwd: string | null
  branch: string | null
  updatedAt: number // mtime en ms
}

const SESSION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// Solo un UUID llega a la línea de comandos: el id se escribe en una consola.
export function isSessionId(x: string): boolean {
  return SESSION_ID.test(x)
}
