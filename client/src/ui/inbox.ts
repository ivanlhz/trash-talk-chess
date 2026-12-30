/**
 * Mientras una pantalla cambia, lo que manda el árbitro espera aquí: no puede pintarse en la que se va.
 * Se entrega después, entero y en orden.
 */
export class Inbox<T> {
  /** Cambios de pantalla aún por aplicar. */
  private pending = 0
  private readonly items: T[] = []
  private readonly deliver: (item: T) => void

  constructor(deliver: (item: T) => void) { this.deliver = deliver }

  readonly receive = (item: T): void => { if (this.pending) this.items.push(item); else this.deliver(item) }

  /** Retiene los envíos desde ahora hasta que se ejecute la función devuelta. */
  hold(change: () => void): () => void {
    this.pending++
    return () => {
      try { change() } finally {
        this.pending--
        // Una entrega puede empezar otro cambio: lo que quede espera al siguiente.
        while (!this.pending && this.items.length) this.deliver(this.items.shift()!)
      }
    }
  }
}
