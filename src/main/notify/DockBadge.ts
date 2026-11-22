// El número del Dock. En macOS solo se ve si la app tiene permiso para mostrar
// notificaciones, y ese permiso se pide con la primera. Por eso se recuerda el
// último número y se vuelve a aplicar después de cada aviso y cuando la app pasa
// al frente.
export class DockBadge {
  private count = 0

  constructor(private readonly apply: (n: number) => void) {}

  set(n: number): void {
    this.count = n
    this.apply(n)
  }

  reapply(): void {
    this.apply(this.count)
  }
}
