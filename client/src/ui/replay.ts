import { tr } from './locale.ts'
import type { Tape } from '../../../shared/replay.ts'
import type { LoggedEvent } from '../../../shared/types.ts'
import { h, sleep } from './dom.ts'

/** Lo que el reproductor necesita de la pantalla de la partida. */
export interface Stage {
  load(events: LoggedEvent[]): void
  push(event: LoggedEvent): void
  /** Se resuelve cuando acaban las animaciones pendientes. */
  settled(): Promise<void>
  /** Congela o suelta el reloj de la jugada. */
  hold(on: boolean): void
}

const SPEEDS = [1, 2, 4]

/** Reproduce una partida acabada sobre la misma pantalla que el directo. */
export class Replay {
  readonly controls: HTMLElement[]
  private readonly stage: Stage
  private readonly tape: Tape
  private cursor = 0
  private speed = 1
  private playing = false
  /** Cambia con cada orden: lo que estuviera en marcha se da por cancelado. */
  private epoch = 0
  private readonly toggleButton = h('button', { type: 'button', class: 'control control-toggle', onclick: () => this.toggle() })
  private readonly speedButton = h('button', { type: 'button', class: 'control', 'aria-label': tr('Velocidad', 'Speed'), onclick: () => this.nextSpeed() })
  private readonly slider = h('input', { type: 'range', class: 'scrub', min: 0, step: 1, 'aria-label': tr('Ir a la jugada', 'Go to move'), oninput: () => this.seek(this.slider.valueAsNumber) })

  constructor(stage: Stage, tape: Tape) {
    this.stage = stage
    this.tape = tape
    this.slider.max = String(tape.stops.length - 1)
    this.controls = [
      h('button', { type: 'button', class: 'control', 'aria-label': tr('Jugada anterior', 'Previous move'), onclick: () => this.step(-1) }, '‹'),
      this.toggleButton,
      h('button', { type: 'button', class: 'control', 'aria-label': tr('Jugada siguiente', 'Next move'), onclick: () => this.step(1) }, '›'),
      h('label', { class: 'scrub-box' }, this.slider), this.speedButton,
    ]
    addEventListener('keydown', this.onKey)
    this.paint()
  }

  start(): void { this.cursor = 0; void this.run() }

  close(): void {
    this.epoch++
    this.playing = false
    removeEventListener('keydown', this.onKey)
    this.stage.hold(false)
  }

  /** Última jugada completa que se ve. */
  private get ply(): number { return Math.max(0, this.tape.stops.findLastIndex((stop) => stop <= this.cursor)) }

  /** Añade un suceso posterior al final de la partida. */
  append(event: LoggedEvent): void {
    const { events, waits, stops } = this.tape
    const done = !this.playing && this.cursor >= events.length
    events.push(event)
    waits.push(0)
    stops[stops.length - 1] = events.length
    // Si aún se está reproduciendo, llegará a él por su cuenta.
    if (done) { this.cursor = events.length; this.stage.push(event) }
  }

  toggle(): void {
    if (this.playing) this.halt()
    else if (this.cursor >= this.tape.events.length) this.start()
    else void this.run()
  }

  step(by: 1 | -1): void {
    const { ply } = this
    // Atrás, con la jugada siguiente a medio pensar, vuelve primero a la que se está viendo.
    const midway = this.cursor > this.tape.stops[ply]!
    this.halt()
    this.seek(by < 0 && midway ? ply : ply + by)
  }

  seek(ply: number): void {
    const { stops, events } = this.tape
    const resume = this.playing
    this.epoch++
    this.cursor = stops[Math.max(0, Math.min(stops.length - 1, ply))]!
    this.stage.load(events.slice(0, this.cursor))
    if (resume && this.cursor < events.length) void this.run()
    else this.halt()
  }

  private halt(): void {
    this.epoch++
    this.playing = false
    this.stage.hold(true)
    this.paint()
  }

  private nextSpeed(): void {
    this.speed = SPEEDS[(SPEEDS.indexOf(this.speed) + 1) % SPEEDS.length]!
    this.paint()
  }

  private async run(): Promise<void> {
    const epoch = ++this.epoch
    this.playing = true
    this.stage.hold(false)
    this.paint()
    // Una animación anterior a la pausa puede seguir en curso.
    await this.stage.settled()
    while (epoch === this.epoch && this.cursor < this.tape.events.length) {
      await sleep(this.tape.waits[this.cursor]! / this.speed)
      if (epoch !== this.epoch) return
      this.stage.push(this.tape.events[this.cursor++]!)
      this.paint()
      await this.stage.settled()
    }
    if (epoch === this.epoch) { this.playing = false; this.paint() }
  }

  private readonly onKey = (event: KeyboardEvent): void => {
    if (document.querySelector('dialog[open]') || event.ctrlKey || event.metaKey || event.altKey) return
    const { target } = event
    if (event.key === ' ' && !(target instanceof HTMLButtonElement)) { event.preventDefault(); this.toggle() }
    if (target === this.slider) return
    if (event.key === 'ArrowLeft') { event.preventDefault(); this.step(-1) }
    if (event.key === 'ArrowRight') { event.preventDefault(); this.step(1) }
  }

  private paint(): void {
    const { ply } = this
    const done = this.cursor >= this.tape.events.length
    this.toggleButton.textContent = this.playing ? tr('Pausa', 'Pause') : done ? tr('Otra vez', 'Restart') : tr('Seguir', 'Resume')
    this.speedButton.textContent = `${this.speed}×`
    this.slider.value = String(ply)
    this.slider.setAttribute('aria-valuetext', ply ? `${tr('Jugada ', 'Move ')}${Math.ceil(ply / 2)}, ${ply % 2 ? tr('blancas', 'white') : tr('negras', 'black')}` : tr('Inicio', 'Start'))
  }
}
