// ¿Hay un diálogo abierto encima de la interfaz? Los paneles que atienden
// Escape en la fase de captura lo consultan para no tragarse el Escape del diálogo.
export function dialogOpen(doc: Pick<Document, 'querySelector'> = document): boolean {
  return doc.querySelector('.confirm, [role="dialog"]') !== null
}
