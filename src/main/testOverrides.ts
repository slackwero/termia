export interface TestOverrides {
  claudeBin?: string
  securityBin?: string
  gitlabBase?: string // un GitLab falso: atiende /oauth y /api/v4
  gitlabCallbackPort?: number
  dockerBin?: string
  localAddresses?: string[]
  // Retrasa la respuesta de las búsquedas de menos de 3 letras, para probar que
  // la interfaz descarta las respuestas viejas.
  searchSlowMs?: number
  // Lo que se "elige" en el selector de carpetas, sin abrirlo: 'default' es la
  // carpeta propuesta, '' es Cancelar, y si no, una ruta absoluta o con ~/.
  pickFolder?: string
}

// Los programas falsos de las pruebas se indican con variables TERMIA_*. Solo
// valen cuando `allowed` es verdadero (ver testHooksAllowed): la app instalada
// las ignora.
export function testOverrides(env: NodeJS.ProcessEnv, allowed: boolean): TestOverrides {
  if (!allowed) return {}
  const out: TestOverrides = {}
  if (env.TERMIA_CLAUDE_BIN) out.claudeBin = env.TERMIA_CLAUDE_BIN
  if (env.TERMIA_SECURITY_BIN) out.securityBin = env.TERMIA_SECURITY_BIN
  if (env.TERMIA_GITLAB_BASE) out.gitlabBase = env.TERMIA_GITLAB_BASE
  if (env.TERMIA_GITLAB_CALLBACK_PORT && /^\d{1,5}$/.test(env.TERMIA_GITLAB_CALLBACK_PORT)) {
    out.gitlabCallbackPort = Number(env.TERMIA_GITLAB_CALLBACK_PORT)
  }
  if (env.TERMIA_DOCKER_BIN) out.dockerBin = env.TERMIA_DOCKER_BIN
  if (env.TERMIA_LOCAL_ADDRESSES) {
    out.localAddresses = env.TERMIA_LOCAL_ADDRESSES.split(',').map((a) => a.trim()).filter(Boolean)
  }
  if (env.TERMIA_SEARCH_SLOW_MS && /^\d{1,5}$/.test(env.TERMIA_SEARCH_SLOW_MS)) {
    out.searchSlowMs = Number(env.TERMIA_SEARCH_SLOW_MS)
  }
  const pick = env.TERMIA_PICK_FOLDER
  if (pick !== undefined && (pick === '' || pick === 'default' || pick.startsWith('/') || pick.startsWith('~/'))) {
    out.pickFolder = pick
  }
  return out
}
