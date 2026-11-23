// ¿Hay un diálogo o un menú abierto encima de la interfaz? Los paneles que
// atienden Escape en la fase de captura lo consultan para no tragarse el Escape
// de lo que está encima (así un menú se cierra antes que el panel de debajo).
export function dialogOpen(doc: Pick<Document, 'querySelector'> = document): boolean {
  return doc.querySelector('.confirm, [role="dialog"], [role="menu"]') !== null
}
