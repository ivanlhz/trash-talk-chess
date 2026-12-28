import type { LoggedEvent } from '../../../shared/types.ts'

/** Más de estas jugadas en espera y la pantalla deja de animar hasta ponerse al día. */
export const MAX_BEHIND = 2

/** Reproduce los sucesos en orden, esperando a que acabe cada animación. */
export class EventQueue {
  private items: LoggedEvent[] = []
  private running = false
  private hurry = false
  private epoch = 0
  private readonly play: (event: LoggedEvent, hurry: boolean) => Promise<void>

  constructor(play: (event: LoggedEvent, hurry: boolean) => Promise<void>) { this.play = play }

  push(event: LoggedEvent): void {
    this.items.push(event)
    if (!this.running) void this.drain()
  }

  /** Se resuelve cuando no queda nada por pintar. */
  async idle(): Promise<void> { while (this.running) await new Promise((resolve) => setTimeout(resolve, 20)) }

  /** Olvida lo pendiente; lo que esté a medias termina sin arrastrar a lo siguiente. */
  clear(): void {
    this.items = []
    this.epoch++
    this.running = false
    this.hurry = false
  }

  private async drain(): Promise<void> {
    const epoch = this.epoch
    this.running = true
    while (epoch === this.epoch && this.items.length) {
      const behind = this.items.filter((e) => e.type === 'move').length
      if (behind > MAX_BEHIND) this.hurry = true
      else if (behind === 0) this.hurry = false
      const event = this.items.shift()!
      try { await this.play(event, this.hurry) } catch (error) { console.error('No se pudo pintar', event.type, error) }
    }
    if (epoch === this.epoch) this.running = this.hurry = false
  }
}
