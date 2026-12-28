import type { Color } from '../../../shared/types.ts'
import { BONE, INK, mix } from './color.ts'
import { reducedMotion } from './dom.ts'

const POINTS = 34
const TILT = 0.17

/**
 * El fondo entero es la ventaja: dos colores separados por una membrana diagonal.
 * La probabilidad de victoria la desplaza y cada jugada la golpea.
 */
export class Territory {
  private readonly ctx: CanvasRenderingContext2D
  private readonly canvas: HTMLCanvasElement
  private accents: Record<Color, string> = { w: '#e07a52', b: '#2fc39a' }
  private shades: Record<Color, string> = { w: '#e07a52', b: '#2fc39a' }
  private target = 0.5
  private position = 0.5
  private speed = 0
  /** Va detrás de la frontera: la franja entre ambas es el terreno recién ganado. */
  private trail = 0.5
  private thinking: Color | null = null
  private readonly bend = new Float32Array(POINTS)
  private readonly bendSpeed = new Float32Array(POINTS)
  private last = 0
  private dirty = true

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas
    this.ctx = canvas.getContext('2d', { alpha: false })!
    new ResizeObserver(() => this.resize()).observe(canvas)
    this.resize()
    this.setAccents(this.accents)
    requestAnimationFrame((now) => this.frame(now))
  }

  setAccents(accents: Record<Color, string>): void {
    this.accents = accents
    this.shades = { w: mix(accents.w, INK, 0.1), b: mix(accents.b, INK, 0.1) }
    document.documentElement.style.setProperty('--w', accents.w)
    document.documentElement.style.setProperty('--b', accents.b)
    this.dirty = true
  }

  /** `win`: probabilidad de las blancas, 0-100. Nunca borra del todo al que pierde. */
  setWin(win: number, instant = false): void { this.go(0.5 + ((win - 50) / 100) * 0.78, instant) }

  /** Final de la partida: el ganador se queda con todo. */
  conquer(winner: Color | null, instant = false): void { this.go(winner === null ? 0.5 : winner === 'w' ? 1.25 : -0.25, instant) }

  setThinking(color: Color | null): void { this.thinking = color }

  /** Golpe de un bando contra la frontera, a la altura `at` (0 arriba, 1 abajo). */
  punch(color: Color, strength: number, at = 0.5): void {
    if (reducedMotion.matches) return
    const direction = color === 'w' ? 1 : -1
    for (let i = 0; i < POINTS; i++) this.bendSpeed[i]! += direction * strength * Math.exp(-(((i / (POINTS - 1) - at) / 0.16) ** 2))
  }

  private go(target: number, instant: boolean): void {
    this.target = target
    if (instant || reducedMotion.matches) { this.position = this.trail = target; this.speed = 0; this.dirty = true }
  }

  private resize(): void {
    const ratio = Math.min(devicePixelRatio, 1.5)
    this.canvas.width = Math.max(1, Math.round(this.canvas.clientWidth * ratio))
    this.canvas.height = Math.max(1, Math.round(this.canvas.clientHeight * ratio))
    this.dirty = true
  }

  private frame(now: number): void {
    requestAnimationFrame((next) => this.frame(next))
    const dt = Math.min(0.033, (now - this.last) / 1000)
    this.last = now
    if (!reducedMotion.matches) { this.step(dt, now / 1000); this.dirty = true }
    if (!this.dirty) return
    this.dirty = false
    this.draw()
  }

  private step(dt: number, time: number): void {
    this.speed += ((this.target - this.position) * 46 - this.speed * 8.5) * dt
    this.position += this.speed * dt
    this.trail += (this.position - this.trail) * Math.min(1, dt * 0.9)
    const push = this.thinking === 'w' ? 1 : this.thinking === 'b' ? -1 : 0
    for (let i = 0; i < POINTS; i++) {
      const left = this.bend[Math.max(0, i - 1)]!
      const right = this.bend[Math.min(POINTS - 1, i + 1)]!
      const wave = push * 0.007 * (1 + Math.sin(time * 2.6 - i * 0.42)) + 0.002 * Math.sin(time * 0.9 + i * 0.3)
      this.bendSpeed[i]! += ((left + right - 2 * this.bend[i]!) * 620 + (wave - this.bend[i]!) * 60 - this.bendSpeed[i]! * 5) * dt
    }
    for (let i = 0; i < POINTS; i++) this.bend[i]! += this.bendSpeed[i]! * dt
  }

  /** Trazo de la frontera desplazado `offset` anchos de pantalla. */
  private edge(base: number, offset: number, softness: number): [number, number][] {
    const { width, height } = this.canvas
    const tilt = Math.min(TILT * height, width * 0.16)
    return Array.from({ length: POINTS }, (_, i) => {
      const y = i / (POINTS - 1)
      return [(base + offset + this.bend[i]! * softness) * width + (0.5 - y) * 2 * tilt, y * height]
    })
  }

  private area(from: [number, number][], to: [number, number][], color: string): void {
    const { ctx } = this
    ctx.beginPath()
    this.trace(from)
    this.trace([...to].reverse())
    ctx.closePath()
    ctx.fillStyle = color
    ctx.fill()
  }

  /** Une los puntos con curvas para que la membrana no enseñe esquinas al vibrar. */
  private trace(points: [number, number][]): void {
    const { ctx } = this
    ctx.lineTo(...points[0]!)
    for (let i = 1; i < points.length - 1; i++) {
      const [x, y] = points[i]!
      const [nx, ny] = points[i + 1]!
      ctx.quadraticCurveTo(x, y, (x + nx) / 2, (y + ny) / 2)
    }
    ctx.lineTo(...points.at(-1)!)
  }

  private draw(): void {
    const { ctx, canvas: { width, height } } = this
    const edge = this.edge(this.position, 0, 1)
    const right: [number, number][] = [[width * 3, 0], [width * 3, height]]
    const gained = this.position - this.trail
    const front = this.edge(this.trail, 0, 0)
    ctx.fillStyle = this.accents.w
    ctx.fillRect(0, 0, width, height)
    // Franjas de empuje: ecos de la frontera dentro de cada bando.
    this.area(this.edge(this.position, -0.075, 0.6), this.edge(this.position, -0.028, 0.85), this.shades.w)
    this.area(this.edge(this.position, -0.125, 0.3), this.edge(this.position, -0.108, 0.4), this.shades.w)
    if (gained > 0.004) this.area(front, edge, mix(this.accents.w, BONE, 0.45))
    ctx.save()
    this.area(edge, right, this.accents.b)
    ctx.clip()
    this.area(this.edge(this.position, 0.028, 0.85), this.edge(this.position, 0.075, 0.6), this.shades.b)
    this.area(this.edge(this.position, 0.108, 0.4), this.edge(this.position, 0.125, 0.3), this.shades.b)
    if (gained < -0.004) this.area(edge, front, mix(this.accents.b, BONE, 0.45))
    ctx.restore()
    const line = Math.max(3, width * 0.0032)
    this.area(this.edge(this.position, -line / width / 2, 1), this.edge(this.position, line / width / 2, 1), BONE)
  }
}
