import { cleanText } from '../../../../shared/sanitize'

const GENERIC = 'No pude completar la acción.'

// El texto de un error de una acción de Sistema, listo para mostrar: sin el
// prefijo que Electron le pone a los errores de IPC y sin caracteres de control.
export function actionErrorMessage(err: unknown): string {
  if (!(err instanceof Error)) return GENERIC
  const stripped = err.message.replace(/^Error invoking remote method '[^']*':\s*(?:Error:\s*)?/, '')
  const text = cleanText(stripped, 200).trim()
  return text === '' ? GENERIC : text
}
