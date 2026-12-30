import type { LoggedEvent } from '../../../shared/types.ts'
import { Music, type Theme } from './music.ts'

export type SoundName =
  | 'move' | 'capture' | 'castle' | 'promote' | 'check' | 'mate' | 'mistake' | 'blunder' | 'brilliant' | 'illegal'
  | 'chat' | 'bell' | 'hurry' | 'connect' | 'pause' | 'resume' | 'fall' | 'win' | 'draw' | 'stop' | 'tap' | 'podium' | 'swoosh'

/** Sonido de cada suceso; null si no suena. Jaque, mate y victoria los pone la pantalla cuando se ven. */
export function eventSound(event: LoggedEvent): SoundName | null {
  switch (event.type) {
    case 'move': return event.promotion ? 'promote' : event.castle ? 'castle' : event.captured ? 'capture' : 'move'
    case 'eval':
      if (event.quality === 'blunder' || event.quality === 'brilliant') return event.quality
      return event.quality === 'mistake' || event.quality === 'inaccuracy' ? 'mistake' : null
    case 'illegal': return 'illegal'
    case 'chat': return 'chat'
    case 'paused': return 'pause'
    case 'resumed': return 'resume'
    case 'waiting': return event.connected ? 'connect' : null
    case 'end': return event.winner ? null : event.reason === 'stopped' ? 'stop' : 'draw'
    default: return null
  }
}

/** Las dos piezas con las que se hace todo: una nota y un golpe de ruido filtrado. */
export class Kit {
  private readonly ctx: BaseAudioContext
  private readonly out: AudioNode
  private readonly start: number

  constructor(ctx: BaseAudioContext, out: AudioNode, start: number) { this.ctx = ctx; this.out = out; this.start = start }

  private envelope(at: number, length: number, volume: number): GainNode {
    const gain = this.ctx.createGain()
    const t = this.start + at
    gain.gain.setValueAtTime(0.0001, t)
    gain.gain.exponentialRampToValueAtTime(volume, t + 0.005)
    gain.gain.exponentialRampToValueAtTime(0.0001, t + length)
    gain.connect(this.out)
    return gain
  }

  tone(type: OscillatorType, from: number, at: number, length: number, volume: number, to = from): void {
    const osc = this.ctx.createOscillator()
    const t = this.start + at
    osc.type = type
    osc.frequency.setValueAtTime(from, t)
    if (to !== from) osc.frequency.exponentialRampToValueAtTime(to, t + length)
    osc.connect(this.envelope(at, length, volume))
    osc.start(t)
    osc.stop(t + length)
  }

  noise(filter: BiquadFilterType, frequency: number, at: number, length: number, volume: number): void {
    const { ctx } = this
    const buffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * length), ctx.sampleRate)
    const data = buffer.getChannelData(0)
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1
    const source = ctx.createBufferSource()
    source.buffer = buffer
    const band = ctx.createBiquadFilter()
    band.type = filter
    band.frequency.value = frequency
    source.connect(band).connect(this.envelope(at, length, volume))
    source.start(this.start + at)
  }

  /** Acorde de fondo: entra y se va despacio. */
  pad(frequency: number, at: number, length: number, volume: number, bright: number): void {
    const { ctx } = this
    const t = this.start + at
    const [osc, filter, gain] = [ctx.createOscillator(), ctx.createBiquadFilter(), ctx.createGain()]
    osc.type = 'sawtooth'
    osc.frequency.value = frequency
    filter.type = 'lowpass'
    filter.frequency.value = bright
    gain.gain.setValueAtTime(0, t)
    gain.gain.linearRampToValueAtTime(volume, t + length * 0.25)
    gain.gain.setValueAtTime(volume, t + length * 0.7)
    gain.gain.linearRampToValueAtTime(0, t + length * 1.05)
    osc.connect(filter).connect(gain).connect(this.out)
    osc.start(t)
    osc.stop(t + length * 1.05)
  }

  /** Madera contra madera: así cae una pieza. */
  knock(at: number, volume = 1): void {
    this.noise('bandpass', 1900, at, 0.045, 0.9 * volume)
    this.tone('sine', 250, at, 0.13, 0.6 * volume, 120)
    this.tone('triangle', 710, at, 0.05, 0.22 * volume, 520)
  }

  chord(type: OscillatorType, notes: number[], at: number, length: number, volume: number): void {
    for (const note of notes) this.tone(type, note, at, length, volume)
  }
}

const SCORES: Record<SoundName, (k: Kit) => void> = {
  move: (k) => k.knock(0),
  capture: (k) => {
    k.knock(0, 1.1)
    k.tone('sine', 150, 0, 0.26, 0.8, 48)
    k.noise('lowpass', 900, 0, 0.16, 0.7)
    // Los trozos de la pieza rota.
    for (const [at, pitch] of [[0.07, 2600], [0.12, 3400], [0.18, 2200], [0.25, 3000]] as const) k.noise('bandpass', pitch, at, 0.04, 0.3)
  },
  castle: (k) => { k.knock(0); k.knock(0.42, 0.85) },
  promote: (k) => { k.knock(0); [523, 659, 784, 1047].forEach((note, i) => k.tone('triangle', note, 0.06 + i * 0.075, 0.34, 0.34)) },
  check: (k) => { k.tone('sawtooth', 587, 0, 0.14, 0.18); k.tone('sawtooth', 831, 0.13, 0.3, 0.2); k.tone('sine', 98, 0.13, 0.35, 0.5, 62) },
  mate: (k) => {
    k.tone('sine', 110, 0, 0.9, 0.9, 38)
    k.noise('lowpass', 420, 0, 0.5, 0.8)
    k.chord('sawtooth', [147, 175, 220, 294], 0.05, 0.95, 0.09)
  },
  mistake: (k) => { k.tone('triangle', 330, 0, 0.13, 0.5); k.tone('triangle', 262, 0.12, 0.26, 0.55, 247) },
  // El trombón triste de toda la vida.
  blunder: (k) => {
    [311, 294, 277].forEach((note, i) => k.tone('sawtooth', note, i * 0.19, 0.24, 0.45))
    k.tone('sawtooth', 262, 0.57, 0.8, 0.5, 165)
    k.tone('square', 131, 0.57, 0.75, 0.16, 82)
  },
  brilliant: (k) => [1047, 1319, 1568, 2093, 2637].forEach((note, i) => k.tone('sine', note, i * 0.06, 0.55, 0.34)),
  illegal: (k) => { for (const at of [0, 0.17]) { k.tone('square', 116, at, 0.14, 0.34); k.tone('square', 123, at, 0.14, 0.28) } },
  chat: (k) => { k.tone('sine', 520, 0, 0.07, 0.24, 760); k.tone('sine', 780, 0.07, 0.1, 0.18, 880) },
  // Campana de boxeo: tres toques.
  bell: (k) => { for (const at of [0, 0.24, 0.48]) [[880, 0.3], [2217, 0.16], [3340, 0.08], [4700, 0.04]].forEach(([note, volume]) => k.tone('sine', note!, at, at === 0.48 ? 1.5 : 0.5, volume!)) },
  hurry: (k) => { for (let i = 0; i < 4; i++) k.noise('bandpass', i % 2 ? 2100 : 2900, i * 0.25, 0.05, 1.8) },
  connect: (k) => { k.tone('triangle', 523, 0, 0.14, 0.3); k.tone('triangle', 784, 0.12, 0.26, 0.3) },
  pause: (k) => { k.tone('triangle', 440, 0, 0.18, 0.34); k.tone('triangle', 294, 0.17, 0.36, 0.34) },
  resume: (k) => { k.tone('triangle', 294, 0, 0.14, 0.32); k.tone('triangle', 440, 0.13, 0.28, 0.32) },
  fall: (k) => { k.tone('sine', 120, 0, 0.36, 0.9, 44); k.noise('lowpass', 600, 0, 0.2, 0.7); k.knock(0.17, 0.45); k.knock(0.27, 0.22) },
  win: (k) => {
    // El nombre golpea a los 0,66 s; después, fanfarria y público.
    k.noise('highpass', 1400, 0.02, 0.5, 0.12)
    k.tone('sine', 130, 0.64, 0.6, 0.9, 40)
    k.noise('lowpass', 700, 0.64, 0.3, 0.7)
    ;[[392, 0.72], [523, 0.86], [659, 1], [784, 1.14]].forEach(([note, at]) => { k.tone('sawtooth', note!, at!, 0.17, 0.13); k.tone('triangle', note!, at!, 0.2, 0.22) })
    k.chord('sawtooth', [523, 659, 784], 1.32, 1.3, 0.09)
    k.chord('triangle', [262, 1047], 1.32, 1.4, 0.2)
    k.noise('bandpass', 1100, 1.3, 1.9, 0.22)
  },
  draw: (k) => { k.chord('triangle', [392, 494], 0, 0.4, 0.32); k.chord('triangle', [349, 440], 0.32, 0.8, 0.32) },
  stop: (k) => k.tone('triangle', 330, 0, 0.3, 0.3, 196),
  tap: (k) => { k.noise('bandpass', 2400, 0, 0.025, 0.35); k.tone('triangle', 440, 0, 0.06, 0.16, 620) },
  swoosh: (k) => { k.noise('bandpass', 900, 0, 0.16, 0.3); k.noise('bandpass', 1800, 0.08, 0.18, 0.35); k.noise('highpass', 3600, 0.17, 0.22, 0.2) },
  // Un golpe por escalón y el brillo del primero.
  podium: (k) => {
    [0.15, 0.4, 0.65].forEach((at, i) => { k.tone('sine', 110 + i * 35, at, 0.25, 0.7, 50); k.noise('lowpass', 700, at, 0.1, 0.5) })
    ;[784, 1047, 1319, 1568].forEach((note, i) => k.tone('triangle', note, 0.85 + i * 0.07, 0.6, 0.22))
  },
}

const VOLUME = 0.5
/** La música acompaña: por debajo de cualquier efecto. */
const MUSIC_VOLUME = 0.2

/** Programa un sonido en cualquier contexto de audio, también en uno que solo calcula. */
export function score(ctx: BaseAudioContext, name: SoundName, out: AudioNode, at = 0): void {
  SCORES[name](new Kit(ctx, out, at))
}

const STORE = 'ttc-sonido'

export class Sound {
  on = true
  private ctx: AudioContext | null = null
  /** Salida de los efectos. Al silenciar se tira entera, con lo que tuviera programado. */
  private out: GainNode | null = null
  private limiter: AudioNode | null = null
  private player: Music | null = null
  private theme: Theme | null = null
  private heat = 0

  constructor() {
    try { this.on = localStorage.getItem(STORE) !== 'no' } catch { /* Sin almacenamiento solo se pierde el recuerdo. */ }
    // El navegador no deja sonar nada hasta el primer gesto en la página.
    for (const gesture of ['pointerdown', 'keydown']) addEventListener(gesture, () => this.wake(), { capture: true })
    addEventListener('click', ({ target }) => { if (target instanceof Element && target.closest('button:not([data-quiet]), .choice input, summary')) this.play('tap') })
    document.addEventListener('visibilitychange', () => this.sync())
  }

  toggle(): void {
    this.on = !this.on
    try { localStorage.setItem(STORE, this.on ? 'si' : 'no') } catch { /* ídem */ }
    if (!this.on) this.cut()
    this.sync()
    this.play('move')
  }

  /** Corta los efectos en marcha y los que aún no han empezado. */
  private cut(): void {
    const { ctx, out } = this
    if (!ctx || !out) return
    // Un corte seco chasquea: baja en unas centésimas.
    out.gain.setTargetAtTime(0, ctx.currentTime, 0.015)
    setTimeout(() => out.disconnect(), 150)
    this.out = this.effects(ctx)
  }

  private effects(ctx: AudioContext): GainNode {
    const out = ctx.createGain()
    out.gain.value = VOLUME
    out.connect(this.limiter!)
    return out
  }

  /** Tema de fondo; null lo apaga. */
  music(theme: Theme | null): void { this.theme = theme; this.sync() }

  /** 0: igualada. 1: a punto de decidirse. La música de la partida se va cargando. */
  tension(heat: number): void { this.heat = heat; this.sync() }

  /** Con la pestaña oculta la música calla; los avisos siguen sonando. */
  private sync(): void {
    if (!this.player) return
    this.player.heat = this.heat
    this.player.play(this.on && !document.hidden ? this.theme : null)
  }

  play(name: SoundName, delay = 0): void {
    // Con el audio dormido los sonidos se acumularían y saldrían todos juntos al despertar.
    if (!this.on || this.ctx?.state !== 'running') return
    score(this.ctx, name, this.out!, this.ctx.currentTime + 0.01 + delay)
  }

  private wake(): void {
    if (!this.ctx) {
      try { this.ctx = new AudioContext() } catch { return }
      // Varios sonidos a la vez no deben saturar.
      const limiter = this.limiter = this.ctx.createDynamicsCompressor()
      limiter.connect(this.ctx.destination)
      this.out = this.effects(this.ctx)
      const low = this.ctx.createGain()
      low.gain.value = MUSIC_VOLUME
      low.connect(limiter)
      this.player = new Music(this.ctx, low)
    }
    if (this.ctx.state !== 'running') void this.ctx.resume().then(() => this.sync(), () => {})
    else this.sync()
  }
}
