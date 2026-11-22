// Una sesión guardada de Claude Code (`~/.claude/projects/<carpeta>/<uuid>.jsonl`).
export interface ClaudeSession {
  id: string // UUID, el nombre del archivo
  title: string // ai-title, si no last-prompt, si no 'Sesión sin título'
  cwd: string | null
  branch: string | null
  updatedAt: number // mtime en ms
}
