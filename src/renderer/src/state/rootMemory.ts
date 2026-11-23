// Cuántas raíces (proyectos) recuerdan las memorias por raíz del explorador:
// árboles, pedidos pendientes y desplazamiento. Pasado el tope se olvida la que
// hace más que no se usa, para que una sesión larga entre muchos proyectos no
// acumule estado sin límite.
export const MAX_REMEMBERED_ROOTS = 20

// Un mapa de raíz a valor que solo guarda las usadas más recientemente. Leer o
// escribir una raíz la deja como la más reciente.
export class RootMemory<V> {
  private readonly map = new Map<string, V>()

  constructor(private readonly max: number = MAX_REMEMBERED_ROOTS) {}

  get size(): number {
    return this.map.size
  }

  keys(): IterableIterator<string> {
    return this.map.keys()
  }

  get(root: string): V | undefined {
    const v = this.map.get(root)
    if (v === undefined) return undefined
    this.map.delete(root)
    this.map.set(root, v)
    return v
  }

  set(root: string, value: V): void {
    this.map.delete(root)
    this.map.set(root, value)
    while (this.map.size > this.max) {
      const oldest = this.map.keys().next()
      if (oldest.done) break
      this.map.delete(oldest.value)
    }
  }
}
