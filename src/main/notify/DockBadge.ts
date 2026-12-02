// El número del Dock. En macOS solo se ve si la app tiene permiso para mostrar
// notificaciones, y ese permiso se pide con la primera. Por eso se recuerda el
// último número y se vuelve a aplicar después de cada aviso y cuando la app pasa
// al frente.
//
// El ajuste «Número en el Dock» lo apaga sin olvidar el conteo: al encenderlo,
// vuelve el de ese momento.
export class DockBadge {
  private count = 0
  private enabled = true

  constructor(private readonly apply: (n: number) => void) {}

  set(n: number): void {
    this.count = n
    this.reapply()
  }

  reapply(): void {
    this.apply(this.enabled ? this.count : 0)
  }

  setEnabled(on: boolean): void {
    this.enabled = on
    this.reapply()
  }
}
