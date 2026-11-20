import { join } from 'node:path'

const APP_DIR = 'TermIA'

// La app de desarrollo usa su propia carpeta de datos: así, desarrollar TermIA
// desde una TermIA instalada no pisa las favoritas de la instalada.
export function userDataDir(o: { isPackaged: boolean; appData: string; override: string | undefined }): string {
  if (o.override) return o.override
  return join(o.appData, o.isPackaged ? APP_DIR : `${APP_DIR}-dev`)
}

// Las variables de prueba (TERMIA_USER_DATA_DIR, TERMIA_RENDERER) solo valen en
// desarrollo o en la variante de prueba empaquetada, marcada en su package.json
// por electron-builder.test.yml. La app instalada las ignora.
export function testHooksAllowed(o: { isPackaged: boolean; packageJson: Record<string, unknown> }): boolean {
  return !o.isPackaged || o.packageJson.termiaTestBuild === true
}

// El archivo que escribe la statusline del usuario. Desarrollo e instalada lo leen
// del mismo lugar, el que indica el README.
export function limitsFile(o: { appData: string; override: string | undefined }): string {
  return join(o.override ?? join(o.appData, APP_DIR), 'claude-statusline.json')
}
