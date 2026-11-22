export interface TestOverrides {
  claudeBin?: string
  ghBin?: string
  securityBin?: string
  gitlabApiBase?: string
}

// Los programas falsos de las pruebas se indican con variables TERMIA_*. Solo
// valen cuando `allowed` es verdadero (ver testHooksAllowed): la app instalada
// las ignora.
export function testOverrides(env: NodeJS.ProcessEnv, allowed: boolean): TestOverrides {
  if (!allowed) return {}
  const out: TestOverrides = {}
  if (env.TERMIA_CLAUDE_BIN) out.claudeBin = env.TERMIA_CLAUDE_BIN
  if (env.TERMIA_GH_BIN) out.ghBin = env.TERMIA_GH_BIN
  if (env.TERMIA_SECURITY_BIN) out.securityBin = env.TERMIA_SECURITY_BIN
  if (env.TERMIA_GITLAB_API) out.gitlabApiBase = env.TERMIA_GITLAB_API
  return out
}
