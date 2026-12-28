/** Un tramo de animación: `run` recibe el progreso 0..1. Con `dur` 0 es un golpe puntual. */
export interface Clip {
  at: number
  dur: number
  run(k: number): void
  /** Efecto pasajero: se omite si la animación se salta. */
  fx?: boolean
}

interface Playing { clips: Clip[]; done: Set<Clip>; total: number; elapsed: number; end(): void; resolve(): void; timer: ReturnType<typeof setTimeout> }

/**
 * Reproduce una animación cada vez. La promesa se resuelve siempre: al acabar, al saltarla,
 * al cortarla o por temporizador si la pestaña está oculta y no hay fotogramas.
 */
export class Timeline {
  private playing: Playing | null = null

  play(clips: Clip[], total: number, end: () => void, instant: boolean): Promise<void> {
    this.finish()
    return new Promise((resolve) => {
      const timer = setTimeout(() => this.finish(), total * 1000 + 600)
      this.playing = { clips: [...clips].sort((a, b) => a.at - b.at), done: new Set(), total, elapsed: 0, end, resolve, timer }
      if (instant || document.hidden) this.finish()
    })
  }

  update(dt: number) {
    const p = this.playing
    if (!p) return
    p.elapsed += dt
    for (const clip of p.clips) {
      if (p.elapsed < clip.at) break
      if (p.done.has(clip)) continue
      const k = clip.dur > 0 ? Math.min(1, (p.elapsed - clip.at) / clip.dur) : 1
      if (k === 1) p.done.add(clip)
      clip.run(k)
    }
    if (p.elapsed >= p.total) this.finish()
  }

  /** Lleva la animación en curso a su estado final. */
  finish() {
    const p = this.playing
    if (!p) return
    this.playing = null
    clearTimeout(p.timer)
    try {
      for (const clip of p.clips) if (!p.done.has(clip) && !clip.fx) clip.run(1)
      p.end()
    } finally { p.resolve() }
  }

  /** La abandona donde esté; quien llama deja el tablero en el estado que quiera. */
  abort() {
    const p = this.playing
    if (!p) return
    this.playing = null
    clearTimeout(p.timer)
    p.resolve()
  }
}
