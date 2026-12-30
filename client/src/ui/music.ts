import { Kit } from './sound.ts'

export type Theme = 'menu' | 'match'

interface Song {
  /** Segundos por semicorchea. */
  step: number
  /** Un acorde por compás, en notas MIDI. */
  chords: number[][]
  /** Notas sueltas que caben sobre cualquiera de los acordes. */
  scale: number[]
  /** Semicorcheas en las que entra cada instrumento. */
  kick: number[]
  snare: number[]
  bass: number[]
}

const SONGS: Record<Theme, Song> = {
  // Entrada al cuadrilátero: ritmo de velada, con aire.
  menu: {
    step: 60 / 94 / 4,
    chords: [[50, 57, 60, 65], [46, 53, 57, 62], [48, 55, 60, 64], [45, 52, 55, 60], [50, 57, 60, 65], [46, 53, 57, 62], [43, 50, 58, 62], [45, 52, 57, 61]],
    scale: [62, 65, 67, 69, 72, 74, 77], kick: [0, 7, 10], snare: [4, 12], bass: [0, 3, 7, 10, 14],
  },
  // Duelo: más lento y oscuro, para que se pueda pensar encima.
  match: {
    step: 60 / 80 / 4,
    chords: [[40, 47, 52, 55], [40, 47, 52, 55], [36, 43, 52, 55], [38, 45, 50, 54], [40, 47, 52, 55], [45, 48, 52, 57], [36, 43, 52, 55], [35, 42, 51, 54]],
    scale: [64, 67, 69, 71, 74, 76, 79], kick: [0, 10], snare: [12], bass: [0, 6, 10],
  },
}

const hertz = (midi: number): number => 440 * 2 ** ((midi - 69) / 12)
const AHEAD = 0.35

/** Escribe un compás de un tema. `bar` cuenta desde el principio y `heat` va de 0 a 1. */
export function playBar(ctx: BaseAudioContext, out: AudioNode, theme: Theme, bar: number, at: number, heat: number): void {
  const song = SONGS[theme]
  const { step } = song
  const k = new Kit(ctx, out, at)
  const chord = song.chords[bar % song.chords.length]!
  // Cada ocho compases cambia lo que suena: así la vuelta no se nota tanto.
  const part = Math.floor(bar / 8) % 4
  const drums = theme === 'menu' ? part !== 0 || bar % 8 > 3 : heat > 0.25 || part % 2 === 1
  for (const note of chord.slice(1)) k.pad(hertz(note), 0, step * 16, 0.09, 700 + heat * 900)
  for (const i of song.bass) k.tone('triangle', hertz(chord[0]! - (i === 14 ? 2 : 0)), i * step, step * 2.4, 0.5)
  if (drums) {
    for (const i of song.kick) k.tone('sine', 130, i * step, 0.2, 0.85, 42)
    for (const i of song.snare) { k.noise('bandpass', 1700, i * step, 0.13, 0.42); k.tone('triangle', 190, i * step, 0.08, 0.22, 140) }
    for (let i = 0; i < 16; i += heat > 0.6 ? 1 : 2) k.noise('highpass', 7500, i * step, 0.03, i % 4 === 2 ? 0.2 : 0.1)
  } else k.tone('sine', 90, 0, 0.3, 0.6, 40)
  // La melodía se improvisa sobre la escala y descansa a menudo.
  if (part === 0 ? bar % 2 === 1 : bar % 4 !== 3) {
    let spot = Math.floor(Math.random() * song.scale.length)
    for (let i = 0; i < 16; i += 2) {
      if (Math.random() > (theme === 'menu' ? 0.5 : 0.28 + heat * 0.25)) continue
      spot = Math.max(0, Math.min(song.scale.length - 1, spot + Math.floor(Math.random() * 3) - 1))
      const note = hertz(song.scale[spot]!)
      k.tone('triangle', note, i * step, 0.42, 0.2)
      k.tone('sine', note, (i + 3) * step, 0.36, 0.07)
    }
  }
}

/** Encadena compases justo antes de que hagan falta. */
export class Music {
  heat = 0
  private readonly ctx: AudioContext
  private readonly out: AudioNode
  private theme: Theme | null = null
  private voice: GainNode | null = null
  private bar = 0
  private next = 0
  private timer: ReturnType<typeof setInterval> | undefined

  constructor(ctx: AudioContext, out: AudioNode) { this.ctx = ctx; this.out = out }

  play(theme: Theme | null): void {
    if (theme === this.theme) return
    this.theme = theme
    clearInterval(this.timer)
    const now = this.ctx.currentTime
    // El tema anterior se apaga en su propia salida, con lo que ya tuviera escrito.
    const old = this.voice
    if (old) {
      old.gain.cancelScheduledValues(now)
      old.gain.setTargetAtTime(0, now, 0.18)
      setTimeout(() => old.disconnect(), 1500)
    }
    this.voice = null
    if (!theme) return
    const voice = this.voice = this.ctx.createGain()
    voice.gain.setValueAtTime(0, now)
    voice.gain.linearRampToValueAtTime(1, now + 1.5)
    voice.connect(this.out)
    this.bar = 0
    this.next = now + 0.1
    this.timer = setInterval(() => this.write(), 100)
    this.write()
  }

  private write(): void {
    const { ctx, voice, theme } = this
    if (!voice || !theme || ctx.state !== 'running') return
    // Tras una suspensión del equipo no se recupera lo perdido.
    if (this.next < ctx.currentTime) this.next = ctx.currentTime + 0.05
    if (this.next > ctx.currentTime + AHEAD) return
    playBar(ctx, voice, theme, this.bar++, this.next, this.heat)
    this.next += SONGS[theme].step * 16
  }
}
