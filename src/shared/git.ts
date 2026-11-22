export type GitOperation = 'rebase' | 'merge' | 'cherry-pick' | 'revert' | 'bisect'

export interface GitInfo {
  root: string
  // null en un commit suelto (detached)
  branch: string | null
  // oid corto, 7 caracteres
  commit: string | null
  upstream: string | null
  ahead: number
  behind: number
  staged: number
  unstaged: number
  untracked: number
  conflicts: number
  operation: GitOperation | null
  step: { current: number; total: number } | null
  // venció el tiempo: solo se conoce la rama
  partial: boolean
}
