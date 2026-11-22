// Reglas de qué carpetas son demasiado amplias para abrirlas en el panel de
// herramientas. Las usan el proceso principal y la interfaz (sin módulos de Node).

function limpiar(ruta: string): string {
  const partes: string[] = []
  for (const p of ruta.split('/')) {
    if (p === '' || p === '.') continue
    if (p === '..') partes.pop()
    else partes.push(p)
  }
  return '/' + partes.join('/')
}

// Verdadero para `/`, el home, cualquier antecesor del home y todo lo que esté
// bajo `home/Library`.
export function isTooBroad(root: string, home: string): boolean {
  const r = limpiar(root)
  const h = limpiar(home)
  if (r === '/') return true
  if (r === h) return true
  if (h.startsWith(r + '/')) return true
  const lib = h === '/' ? '/Library' : h + '/Library'
  return r === lib || r.startsWith(lib + '/')
}
