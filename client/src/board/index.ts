import * as THREE from 'three'
import type { Color, MoveEvent } from '../../../shared/types.ts'
import { Effects } from './effects.ts'
import { createModels, disposeModels, type PieceType } from './geometry.ts'
import { Rig } from './rig.ts'
import { Table, canvasTexture, squareIndex, squareX, squareZ } from './table.ts'
import { Timeline, type Clip } from './timeline.ts'
import type { Board, BoardOptions, CreateBoard } from './types.ts'

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'
const RED = '#ff2f1c'
/** Alto de cada pieza tumbada en la vista cenital, en casillas. */
const FLAT: Record<PieceType, number> = { k: 0.89, q: 0.87, b: 0.83, n: 0.78, r: 0.72, p: 0.66 }
const WEIGHT: Record<PieceType, number> = { p: 0.6, n: 0.85, b: 0.85, r: 1, q: 1.15, k: 1.15 }

const WHITE = new THREE.Color('#fff')
const UP = new THREE.Vector3(0, 1, 0)
const LYING = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2)
const clamp = (v: number) => Math.min(1, Math.max(0, v))
const mix = (a: number, b: number, k: number) => a + (b - a) * k
const smooth = (k: number) => k * k * (3 - 2 * k)
const outBack = (k: number) => 1 + 2.7 * (k - 1) ** 3 + 1.7 * (k - 1) ** 2

interface Piece {
  type: PieceType; color: Color; square: string
  root: THREE.Group; tilt: THREE.Group; model: THREE.Group; blob: THREE.Mesh
  x: number; z: number; lift: number; shake: number; squash: number; grow: number; spin: number
  /** Inclinación (radianes) hacia la dirección `dir`. */
  lean: number; fall: number; dir: THREE.Vector2
}

function readFen(fen: string) {
  const out = new Map<string, { type: PieceType; color: Color }>()
  fen.split(' ')[0]!.split('/').forEach((row, r) => {
    let file = 0
    for (const ch of row) {
      if (ch >= '1' && ch <= '8') { file += Number(ch); continue }
      const type = ch.toLowerCase()
      if ('pnbrqk'.includes(type) && file < 8) out.set(String.fromCharCode(97 + file) + (8 - r), { type: type as PieceType, color: ch === type ? 'b' : 'w' })
      file++
    }
  })
  return out
}

class Scene implements Board {
  private readonly renderer: THREE.WebGLRenderer
  private readonly scene = new THREE.Scene()
  private readonly rig = new Rig()
  private readonly table = new Table()
  private readonly models = createModels()
  private readonly effects: Effects
  private readonly timeline = new Timeline()
  private readonly container: HTMLElement
  private readonly still: boolean
  private readonly accents: Record<Color, THREE.Color> = { w: new THREE.Color(), b: new THREE.Color() }
  private readonly skins: Record<Color, THREE.MeshPhysicalMaterial>
  private readonly shells: Record<Color, THREE.MeshPhysicalMaterial>
  private readonly bands: Record<Color, THREE.MeshPhysicalMaterial>
  private readonly rims: Record<Color, { value: THREE.Color }> = { w: { value: new THREE.Color() }, b: { value: new THREE.Color() } }
  private readonly spill: Record<Color, THREE.DirectionalLight>
  private readonly blob = canvasTexture(128, (c, s) => {
    const g = c.createRadialGradient(s / 2, s / 2, s * 0.12, s / 2, s / 2, s * 0.5)
    g.addColorStop(0, 'rgba(12,6,3,0.75)'); g.addColorStop(0.55, 'rgba(12,6,3,0.4)'); g.addColorStop(1, 'rgba(12,6,3,0)')
    c.fillStyle = g; c.fillRect(0, 0, s, s)
  })
  private readonly blobGeometry = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2)
  private readonly blobMaterial = new THREE.MeshBasicMaterial({ map: this.blob.texture, transparent: true, depthWrite: false })
  private readonly pieces = new Map<string, Piece>()
  private readonly observer: ResizeObserver
  private environment: THREE.WebGLRenderTarget | null = null
  private thinking: Color | null = null
  private readonly alert: Record<Color, number> = { w: 0, b: 0 }
  private lastMove: { from: string; to: string; color: Color } | null = null
  private view: 'cinema' | 'top' = 'cinema'
  private viewProgress = 0
  private time = 0
  private before = 0
  private frame = 0
  private disposed = false

  constructor({ container, accents, reducedMotion }: BoardOptions) {
    this.container = container
    this.still = this.rig.still = reducedMotion
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' })
    this.renderer.setClearColor(0, 0)
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = THREE.PCFShadowMap
    this.renderer.toneMapping = THREE.NeutralToneMapping
    this.renderer.toneMappingExposure = 1
    const canvas = this.renderer.domElement
    canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block'
    canvas.setAttribute('role', 'img')
    canvas.setAttribute('aria-label', 'Tablero de ajedrez')
    if (getComputedStyle(container).position === 'static') container.style.position = 'relative'
    container.append(canvas)

    const skin = (color: Color, side: THREE.Side = THREE.FrontSide) => {
      const material = new THREE.MeshPhysicalMaterial(color === 'w'
        ? { color: '#e9dabf', roughness: 0.4, clearcoat: 0.4, clearcoatRoughness: 0.25, envMapIntensity: 0.55, vertexColors: true, side }
        : { color: '#1b1714', roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.14, envMapIntensity: 1.35, vertexColors: true, side })
      // Luz de contorno del color del rival: separa la pieza de la casilla oscura.
      material.onBeforeCompile = (shader) => {
        shader.uniforms.rim = this.rims[color]
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', '#include <common>\nuniform vec3 rim;')
          .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
            totalEmissiveRadiance += rim * pow(1.0 - clamp(abs(dot(normal, normalize(vViewPosition))), 0.0, 1.0), 3.6);`)
      }
      return material
    }
    this.skins = { w: skin('w'), b: skin('b') }
    this.shells = { w: skin('w', THREE.DoubleSide), b: skin('b', THREE.DoubleSide) }
    const bandMaterial = () => new THREE.MeshPhysicalMaterial({ roughness: 0.35, clearcoat: 0.8, clearcoatRoughness: 0.2, emissiveIntensity: 0.3 })
    this.bands = { w: bandMaterial(), b: bandMaterial() }
    this.effects = new Effects(this.skins, this.shells)

    const key = new THREE.DirectionalLight('#fff3e2', 2.4)
    key.position.set(-5.5, 10, 3.5)
    key.castShadow = true
    key.shadow.mapSize.set(2048, 2048)
    Object.assign(key.shadow.camera, { left: -6.4, right: 6.4, top: 6.4, bottom: -6.4, near: 2, far: 22 })
    key.shadow.radius = 3.5
    key.shadow.bias = -0.0004
    key.shadow.normalBias = 0.025
    const back = new THREE.DirectionalLight('#ffffff', 0.55)
    back.position.set(3, 5, -9)
    this.spill = { w: new THREE.DirectionalLight('#fff', 0.35), b: new THREE.DirectionalLight('#fff', 0.35) }
    this.spill.w.position.set(-10, 2.2, 0.5)
    this.spill.b.position.set(10, 2.2, -0.5)
    this.scene.add(key, back, this.spill.w, this.spill.b, this.table.group, this.effects.group)

    this.setAccents(accents)
    this.setPosition(START)
    this.observer = new ResizeObserver(() => this.resize())
    this.observer.observe(container)
    document.addEventListener('visibilitychange', this.onVisibility)
    canvas.addEventListener('webglcontextrestored', this.onRestored)
    this.resize()
    this.frame = requestAnimationFrame(this.loop)
  }

  setAccents(accents: Record<Color, string>) {
    for (const c of ['w', 'b'] as const) {
      const accent = this.accents[c].set(accents[c])
      // Un color casi negro no se vería en la base ni en el contorno de las piezas.
      const { h, s, l } = accent.getHSL({ h: 0, s: 0, l: 0 })
      if (l < 0.18) accent.setHSL(h, s, 0.18 + l)
      this.bands[c].color.copy(this.accents[c])
      this.bands[c].emissive.copy(this.accents[c])
      this.spill[c].color.copy(this.accents[c])
      ;(this.table.strips[c].uniforms.color!.value as THREE.Color).copy(this.accents[c])
    }
    this.lightRoom()
    if (this.lastMove) this.mark(this.lastMove, true)
  }

  setPosition(fen: string, lastMove?: { from: string; to: string }) {
    this.timeline.abort()
    this.effects.clear()
    this.effects.unstamp()
    this.table.waves.length = 0
    this.table.rise.fill(1)
    this.table.checkSquare = null
    this.table.release()
    this.rig.calm()
    for (const p of this.pieces.values()) p.root.removeFromParent()
    this.pieces.clear()
    this.reconcile(fen)
    // Con la última jugada hecha, mueve el bando contrario al que tiene el turno.
    const mover: Color = fen.split(' ')[1] === 'b' ? 'w' : 'b'
    this.mark(lastMove ? { ...lastMove, color: mover } : null, true)
  }

  intro() {
    const clips: Clip[] = []
    const { rise } = this.table
    if (!this.still && !document.hidden) { rise.fill(0); for (const p of this.pieces.values()) p.grow = 0 }
    for (let i = 0; i < 64; i++) {
      const file = i & 7, rank = i >> 3
      clips.push({ at: 0.05 + (file + rank) * 0.035, dur: 0.38, run: (k) => { rise[i] = Math.max(0, outBack(k)) } })
    }
    for (const p of this.pieces.values()) {
      const i = squareIndex(p.square), near = p.color === 'w' ? i >> 3 : 7 - (i >> 3)
      const at = 0.55 + Math.abs(p.x) * 0.055 + (1 - Math.min(near, 1)) * 0.12
      const height = 1 + (p.z + 3.5) * 0.17
      clips.push({ at, dur: 0.36, run: (k) => { p.grow = Math.min(1, k * 4); p.lift = (1 - k * k) * height } })
      clips.push({ at: at + 0.36, dur: 0.24, run: (k) => { p.squash = 0.16 * Math.sin(k * Math.PI) * (1 - k) } })
    }
    for (const c of ['w', 'b'] as const) {
      clips.push({ at: 1.05, dur: 0, fx: true, run: () => {
        this.table.wave({ x: 0, z: c === 'w' ? 3.5 : -3.5, color: this.accents[c], amp: 0.05, speed: 9, life: 0.6, owns: (_x, z) => (c === 'w' ? z > 0 : z < 0) })
      } })
    }
    clips.push({ at: 1.0, dur: 0, fx: true, run: () => this.rig.punch(0.7, 0) })
    return this.timeline.play(clips, 1.6, () => { rise.fill(1); for (const p of this.pieces.values()) this.rest(p) }, this.still)
  }

  playMove(move: MoveEvent, onLand?: () => void) {
    this.timeline.finish()
    this.effects.unstamp()
    this.table.checkSquare = null
    this.table.release()
    const piece = this.pieces.get(move.from)
    const last = { from: move.from, to: move.to, color: move.color }
    const end = () => {
      this.reconcile(move.fen)
      this.mark(last, this.still)
      this.table.checkSquare = move.check || move.mate ? this.kingOf(move.color === 'w' ? 'b' : 'w')?.square ?? null : null
    }
    if (!piece) return this.timeline.play([], 0, end, true)

    const clips: Clip[] = []
    const victimSquare = move.captured ? move.capturedSquare ?? move.to : null
    const victim = victimSquare ? this.pieces.get(victimSquare) : undefined
    const hit = this.travel(clips, piece, move.to, 0, victim ? 0.15 : 0)
    const accent = this.accents[move.color]
    const side = squareX(move.to) / 3.5
    // La pieza cambia de casilla ya en el registro, para que la altura que sigue sea la de destino.
    this.pieces.delete(move.from)
    if (victim && victimSquare) this.pieces.delete(victimSquare)
    this.pieces.set(move.to, piece)
    piece.square = move.to
    this.mark(last, false)

    if (victim && victimSquare) {
      const push = new THREE.Vector3(squareX(move.to) - squareX(move.from), 0, squareZ(move.to) - squareZ(move.from)).normalize().multiplyScalar(1.7)
      clips.push({ at: Math.max(0, hit - 0.16), dur: 0, fx: true, run: () => this.rig.punch(1, side) })
      clips.push({ at: hit - 0.03, dur: 0, run: () => victim.root.removeFromParent() })
      clips.push({ at: hit - 0.03, dur: 0, fx: true, run: () => {
        this.effects.shatter(this.models[victim.type], victim.color, victim.model, push)
        this.effects.ring(victimSquare, accent, 2.9, 0.45)
        this.effects.spark(victimSquare, accent, 11)
        this.rig.shake(0.8 * WEIGHT[victim.type])
      } })
    }
    clips.push({ at: hit, dur: 0, fx: true, run: () => {
      const w = WEIGHT[piece.type]
      this.table.wave({ x: squareX(move.to), z: squareZ(move.to), amp: (victim ? 0.15 : 0.07) * w, speed: 9, life: 0.75 })
      if (!victim) this.effects.ring(move.to, accent, 1.7, 0.32, 0.55)
    } })

    if (onLand) clips.push({ at: hit, dur: 0, run: onLand })

    let total = hit + (victim ? 0.4 : 0.26)
    if (move.castle) {
      const rank = move.to[1], from = (move.castle === 'k' ? 'h' : 'a') + rank, to = (move.castle === 'k' ? 'f' : 'd') + rank
      const rook = this.pieces.get(from)
      if (rook) {
        const land = this.travel(clips, rook, to, 0.2, 0.75)
        this.pieces.delete(from)
        this.pieces.set(to, rook)
        rook.square = to
        clips.push({ at: land, dur: 0, fx: true, run: () => {
          this.table.wave({ x: squareX(to), z: squareZ(to), color: accent, amp: 0.09, speed: 8, life: 0.6 })
          this.effects.ring(to, accent, 1.9, 0.38)
        } })
        total = land + 0.26
      }
    }
    if (move.promotion) {
      const crowned = this.make(move.promotion as PieceType, move.color, move.to)
      crowned.root.visible = false
      clips.push({ at: hit + 0.04, dur: 0, fx: true, run: () => {
        this.effects.shatter(this.models.p, piece.color, piece.model, new THREE.Vector3())
        this.effects.ring(move.to, accent, 4.2, 0.7, 1, true)
        this.effects.ring(move.to, accent, 3.4, 0.55)
        this.effects.spark(move.to, accent, 15)
        this.table.wave({ x: squareX(move.to), z: squareZ(move.to), color: accent, amp: 0.12, speed: 8, life: 0.8 })
        this.rig.punch(1.1, side, 1.1)
      } })
      clips.push({ at: hit + 0.04, dur: 0, run: () => { piece.root.removeFromParent(); this.pieces.set(move.to, crowned); crowned.root.visible = true } })
      clips.push({ at: hit + 0.05, dur: 0.45, run: (k) => {
        crowned.grow = Math.max(0.001, outBack(k)); crowned.spin = (1 - k) ** 2 * -7; crowned.lift = Math.sin(k * Math.PI) * 0.45
      } })
      total = hit + 0.6
    }
    if (move.check || move.mate) {
      const king = this.kingOf(move.color === 'w' ? 'b' : 'w')
      if (king) {
        const at = total - 0.2
        clips.push({ at, dur: 0, run: () => { this.table.checkSquare = king.square } })
        clips.push({ at, dur: 0, fx: true, run: () => {
          this.effects.ring(king.square, RED, move.mate ? 4.5 : 2.6, move.mate ? 0.7 : 0.5)
          this.effects.spark(king.square, RED, move.mate ? 18 : 10)
          this.table.wave({ x: king.x, z: king.z, color: move.mate ? new THREE.Color(RED) : undefined, amp: move.mate ? 0.16 : 0.07, speed: 9, life: move.mate ? 0.9 : 0.6 })
          this.rig.punch(move.mate ? 1.5 : 0.9, king.x / 3.5, move.mate ? 1.2 : 0.9)
          this.rig.shake(move.mate ? 1.3 : 0.5)
        } })
        clips.push({ at, dur: 0.32, run: (k) => { king.shake = Math.sin(k * Math.PI * 6) * 0.05 * (1 - k) } })
        total = at + 0.36
      }
    }
    return this.timeline.play(clips, total, end, this.still)
  }

  showQuality(...[quality, square]: Parameters<Board['showQuality']>) {
    this.effects.unstamp()
    if (quality === 'good') return
    const piece = this.pieces.get(square)
    this.effects.stamp(quality, square, piece ? Math.max(0.75, this.models[piece.type].height * 0.86) : 0.6, this.still)
    if (this.still) return
    const at = { x: squareX(square), z: squareZ(square) }
    if (quality === 'brilliant') {
      this.effects.ring(square, '#12b5a6', 4.4, 0.8, 1, true)
      this.effects.ring(square, '#12b5a6', 2.8, 0.55)
      this.table.wave({ ...at, color: new THREE.Color('#12b5a6'), amp: 0.06, speed: 7, life: 0.7 })
    } else if (quality === 'best') this.effects.ring(square, '#6cb52d', 2.2, 0.5)
    else if (quality === 'mistake') this.effects.ring(square, '#f47a1f', 1.8, 0.45)
    else if (quality === 'blunder') {
      this.effects.ring(square, '#d3201a', 2.8, 0.5)
      this.table.wave({ ...at, amp: 0.17, speed: 8, life: 0.8 })
      this.rig.shake(1)
    }
  }

  showIllegal(color: Color) {
    this.alert[color] = 1
    if (!this.still) this.rig.shake(0.5)
  }

  setThinking(color: Color | null) { this.thinking = color }

  finish(...[winner, reason]: Parameters<Board['finish']>) {
    this.timeline.finish()
    this.thinking = null
    // Una partida detenida a mano no tiene desenlace que celebrar.
    if (reason === 'stopped' && !winner) return Promise.resolve()
    const clips: Clip[] = []
    const kings = { w: this.kingOf('w'), b: this.kingOf('b') }
    if (winner) {
      const king = kings[winner === 'w' ? 'b' : 'w'], victor = kings[winner]
      if (king) {
        king.dir.copy(this.clearing(king))
        clips.push({ at: 0, dur: 0.3, run: (k) => { if (k < 1) king.shake = Math.sin(k * 26) * 0.035 } })
        clips.push({ at: 0, dur: 0, fx: true, run: () => this.rig.punch(1.3, king.x / 3.5, 1.15) })
        clips.push({ at: 0.22, dur: 0.5, run: (k) => { king.shake = 0; king.fall = k ** 2.4 } })
        clips.push({ at: 0.72, dur: 0.3, run: (k) => { king.fall = 1 - Math.sin(k * Math.PI) * 0.07 * (1 - k * 0.5) } })
        clips.push({ at: 0.71, dur: 0, fx: true, run: () => {
          this.rig.shake(1.2)
          this.table.wave({ x: king.x + king.dir.x, z: king.z + king.dir.y, amp: 0.13, speed: 9, life: 0.7 })
        } })
      }
      if (victor) clips.push({ at: 0.74, dur: 0, fx: true, run: () => {
        this.table.wave({ x: victor.x, z: victor.z, color: this.accents[winner], amp: 0.12, speed: 11, life: 1.1 })
        this.effects.ring(victor.square, this.accents[winner], 4.5, 0.8, 1, true)
        this.effects.spark(victor.square, this.accents[winner], 12)
      } })
      if (victor) this.table.conquer([{ x: victor.x, z: victor.z, color: this.accents[winner] }], 0.74, this.still)
    } else if (kings.w && kings.b) {
      // Tablas: cada color avanza hasta media distancia y los reyes se inclinan el uno ante el otro.
      const { w, b } = kings
      this.table.conquer([{ x: w.x, z: w.z, color: this.accents.w }, { x: b.x, z: b.z, color: this.accents.b }], 0.05, this.still)
      for (const [own, other, color] of [[w, b, 'w'], [b, w, 'b']] as const) {
        own.dir.set(other.x - own.x, other.z - own.z).normalize()
        clips.push({ at: 0, dur: 0, fx: true, run: () => {
          this.table.wave({
            x: own.x, z: own.z, color: this.accents[color], amp: 0.07, speed: 8, life: 1.15,
            owns: (x, z) => Math.hypot(x - own.x, z - own.z) <= Math.hypot(x - other.x, z - other.z),
          })
          this.effects.ring(own.square, this.accents[color], 2.6, 0.6)
        } })
        clips.push({ at: 0.25, dur: 0.6, run: (k) => { own.lean = 0.34 * outBack(k) } })
      }
    }
    return this.timeline.play(clips, winner ? 1.15 : 0.95, () => {}, this.still)
  }

  setView(view: 'cinema' | 'top') {
    this.view = view
    if (this.still) this.viewProgress = view === 'top' ? 1 : 0
  }

  dispose() {
    if (this.disposed) return
    this.disposed = true
    cancelAnimationFrame(this.frame)
    this.timeline.abort()
    this.observer.disconnect()
    document.removeEventListener('visibilitychange', this.onVisibility)
    this.renderer.domElement.removeEventListener('webglcontextrestored', this.onRestored)
    this.effects.dispose()
    this.table.dispose()
    disposeModels(this.models)
    for (const set of [this.skins, this.shells, this.bands]) for (const m of Object.values(set)) m.dispose()
    this.blob.texture.dispose(); this.blobGeometry.dispose(); this.blobMaterial.dispose()
    this.environment?.dispose()
    this.scene.traverse((o) => { if (o instanceof THREE.DirectionalLight) o.dispose() })
    this.renderer.dispose()
    this.renderer.forceContextLoss()
    this.renderer.domElement.remove()
  }

  // --- piezas ---------------------------------------------------------------------

  private make(type: PieceType, color: Color, square: string): Piece {
    const { body, band, radius } = this.models[type]
    const root = new THREE.Group(), tilt = new THREE.Group(), model = new THREE.Group()
    for (const mesh of [new THREE.Mesh(body, this.skins[color]), new THREE.Mesh(band, this.bands[color])]) {
      mesh.castShadow = mesh.receiveShadow = true
      model.add(mesh)
    }
    const blob = new THREE.Mesh(this.blobGeometry, this.blobMaterial)
    blob.scale.setScalar(radius * 3)
    tilt.add(model)
    root.add(tilt, blob)
    this.scene.add(root)
    return {
      type, color, square, root, tilt, model, blob, x: squareX(square), z: squareZ(square),
      lift: 0, shake: 0, squash: 0, grow: 1, spin: 0, lean: 0, fall: 0, dir: new THREE.Vector2(1, 0),
    }
  }

  private rest(p: Piece) {
    p.x = squareX(p.square); p.z = squareZ(p.square)
    p.lift = p.shake = p.squash = p.spin = p.lean = p.fall = 0
    p.grow = 1
  }

  /** Deja las piezas exactamente como dice el FEN, reutilizando las que ya están bien. */
  private reconcile(fen: string) {
    const wanted = readFen(fen)
    for (const [square, p] of this.pieces) {
      const w = wanted.get(square)
      if (w && w.type === p.type && w.color === p.color) { p.square = square; this.rest(p) }
      else { p.root.removeFromParent(); this.pieces.delete(square) }
    }
    for (const [square, w] of wanted) if (!this.pieces.has(square)) this.pieces.set(square, this.make(w.type, w.color, square))
  }

  private kingOf(color: Color) {
    for (const p of this.pieces.values()) if (p.type === 'k' && p.color === color) return p
    return undefined
  }

  private mark(last: { from: string; to: string; color: Color } | null, instant: boolean) {
    this.lastMove = last
    this.table.mark(last?.from ?? null, last?.to ?? null, this.accents[last?.color ?? 'w'], instant)
  }

  /** Salto con peso: toma impulso, planea hasta su casilla y cae a plomo. Devuelve el instante del impacto. */
  private travel(clips: Clip[], p: Piece, to: string, start: number, extra: number) {
    const x0 = p.x, z0 = p.z, x1 = squareX(to), z1 = squareZ(to), distance = Math.hypot(x1 - x0, z1 - z0)
    const dur = 0.4 + Math.min(distance, 7) * 0.032 + extra * 0.12
    const height = (p.type === 'n' ? 1.15 : 0.55 + distance * 0.05) + extra
    clips.push({ at: start, dur: 0.09, run: (k) => { p.squash = 0.13 * Math.sin(k * Math.PI) } })
    clips.push({ at: start + 0.06, dur, run: (k) => {
      const go = smooth(clamp(k / 0.86))
      p.x = mix(x0, x1, go); p.z = mix(z0, z1, go)
      p.lift = height * (k < 0.52 ? Math.sin((k / 0.52) * Math.PI * 0.5) : 1 - ((k - 0.52) / 0.48) ** 2.4)
      if (distance) p.dir.set((x1 - x0) / distance, (z1 - z0) / distance)
      p.lean = Math.sin(clamp(k / 0.9) * Math.PI * 2) * 0.16
      if (k > 0.8) p.squash = -0.08 * Math.sin(((k - 0.8) / 0.2) * Math.PI)
    } })
    const hit = start + 0.06 + dur
    clips.push({ at: hit, dur: 0.24, run: (k) => { p.lean = 0; p.squash = 0.2 * Math.exp(-k * 3) * Math.cos(k * 9) * (1 - k) } })
    return hit
  }

  /** Dirección con más sitio para que caiga el rey. */
  private clearing(king: Piece) {
    let best = new THREE.Vector2(1, 0), bestCost = Infinity
    for (let i = 0; i < 8; i++) {
      const dir = new THREE.Vector2(Math.cos((i * Math.PI) / 4), Math.sin((i * Math.PI) / 4))
      let cost = Math.abs(dir.y) * 0.2
      const reach = new THREE.Vector2(king.x, king.z).addScaledVector(dir, 1.25)
      if (Math.max(Math.abs(reach.x), Math.abs(reach.y)) > 4.3) cost += 1.5
      for (const p of this.pieces.values()) {
        if (p === king) continue
        const dx = p.x - king.x, dz = p.z - king.z, along = clamp((dx * dir.x + dz * dir.y) / 1.5) * 1.5
        cost += Math.max(0, 0.62 - Math.hypot(dx - dir.x * along, dz - dir.y * along)) * 3
      }
      if (cost < bestCost) { bestCost = cost; best = dir }
    }
    return best
  }

  private readonly q1 = new THREE.Quaternion()
  private readonly q2 = new THREE.Quaternion()
  private readonly axis = new THREE.Vector3()
  private readonly offset = new THREE.Vector3()

  private pose(p: Piece, top: number) {
    const { height, radius } = this.models[p.type]
    const size = mix(1, FLAT[p.type] / height, top) * Math.max(0.0001, p.grow)
    p.root.position.set(p.x + p.shake, this.table.heights[squareIndex(p.square)]! * (p.lift > 0.02 ? 0 : 1) + p.lift, p.z)
    p.blob.visible = top < 0.5 && p.fall === 0
    p.blob.position.y = 0.014 - p.lift
    p.blob.scale.setScalar(radius * 3 * p.grow * (1 - top * 2) / (1 + p.lift * 0.7))

    // En pie: se inclina o cae girando sobre el canto de la base.
    this.axis.set(p.dir.y, 0, -p.dir.x)
    const edge = radius * size
    const angle = p.lean + p.fall * (Math.PI / 2 + Math.atan((radius - 0.1) / height))
    this.q1.setFromAxisAngle(this.axis, angle)
    const pivot = p.fall > 0 || p.lift < 0.02 ? edge * Math.sign(angle) : 0
    this.offset.set(-p.dir.x * pivot, 0, -p.dir.y * pivot).applyQuaternion(this.q1)
    this.offset.x += p.dir.x * pivot; this.offset.z += p.dir.y * pivot
    // Vista cenital: la pieza se tumba y enseña su perfil, como en un diagrama.
    this.q2.setFromAxisAngle(UP, p.fall * (p.dir.x < 0 ? 1 : -1) * Math.PI * 0.5 - (p.lift < 0.02 ? p.lean * Math.sign(p.dir.x || 1) : 0))
    const flat = new THREE.Vector3(0, edge, (height * size) / 2).applyQuaternion(this.q2)
    this.q2.multiply(LYING)
    p.tilt.quaternion.copy(this.q1).slerp(this.q2, top)
    p.tilt.position.copy(this.offset).lerp(flat, top)
    p.tilt.scale.set(size * (1 + p.squash * 0.5), size * (1 - p.squash), size * (1 + p.squash * 0.5))
    // Los caballos miran a la izquierda; en cine, girados hacia el centro del combate.
    const heading = p.type === 'n' ? Math.PI + (p.color === 'w' ? -0.5 : 0.5) * (1 - top) : 0
    p.model.rotation.y = heading + p.spin
  }

  // --- escena ---------------------------------------------------------------------

  /** Estudio de luz para los reflejos: paneles blancos arriba y el territorio de cada rival a los lados. */
  private lightRoom() {
    const room = new THREE.Scene()
    room.background = new THREE.Color('#4a443d')
    const geometry = new THREE.PlaneGeometry(1, 1), materials: THREE.Material[] = []
    const panel = (color: THREE.ColorRepresentation, power: number, x: number, y: number, z: number, w: number, h: number) => {
      const material = new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(power), side: THREE.DoubleSide })
      const mesh = new THREE.Mesh(geometry, material)
      mesh.position.set(x, y, z); mesh.scale.set(w, h, 1); mesh.lookAt(0, 0, 0)
      room.add(mesh); materials.push(material)
    }
    panel('#fff4e2', 7, -3, 9, 3, 7, 4)
    panel('#ffffff', 9, 2, 6, -9, 12, 1.6)
    panel('#fff4e2', 3, 0, 4, 10, 5, 2.5)
    panel(this.accents.w, 3.2, -10, 2, 0, 9, 5)
    panel(this.accents.b, 3.2, 10, 2, 0, 9, 5)
    const generator = new THREE.PMREMGenerator(this.renderer)
    const next = generator.fromScene(room, 0.03)
    this.scene.environment = next.texture
    this.environment?.dispose()
    this.environment = next
    generator.dispose()
    geometry.dispose()
    for (const m of materials) m.dispose()
  }

  private resize() {
    if (this.disposed) return
    const width = this.container.clientWidth, height = this.container.clientHeight
    if (!width || !height) return
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
    this.renderer.setSize(width, height, false)
    this.rig.camera.aspect = width / height
    this.draw(0)
  }

  private readonly onVisibility = () => { if (document.hidden) this.timeline.finish() }
  private readonly onRestored = () => this.lightRoom()

  private readonly loop = (now: number) => {
    if (this.disposed) return
    this.frame = requestAnimationFrame(this.loop)
    const dt = this.before ? Math.min(0.1, (now - this.before) / 1000) : 0
    this.before = now
    this.draw(dt)
  }

  private draw(dt: number) {
    this.time += dt
    this.timeline.update(dt)
    this.viewProgress = Math.min(1, Math.max(0, this.viewProgress + (this.view === 'top' ? dt : -dt) / 0.8))
    const top = this.rig.top = smooth(this.viewProgress)

    for (const c of ['w', 'b'] as const) {
      const strip = this.table.strips[c].uniforms, on = this.thinking === c ? 1 : 0
      const active = strip.glow!.value = mix(strip.glow!.value as number, on, this.still ? 1 : 1 - Math.exp(-dt * 6))
      this.alert[c] = Math.max(0, this.alert[c] - dt / 0.55)
      strip.alert!.value = this.alert[c] > 0 ? (this.still ? 1 : Math.abs(Math.cos(this.alert[c] * Math.PI * 2.5))) : 0
      // El bando que piensa respira con el color de su rival.
      const breath = this.still ? 0.5 : 0.5 + 0.5 * Math.sin(this.time * 4.2)
      this.rims[c].value.copy(this.accents[c]).lerp(WHITE, c === 'b' ? 0.35 * (1 - active) : 0).multiplyScalar((c === 'b' ? 0.55 : 0.03) + active * (0.2 + breath * 0.5))
    }
    this.table.update(dt, this.time, this.still)
    for (const p of this.pieces.values()) {
      this.pose(p, top)
      const alarm = this.alert[p.color]
      if (alarm > 0 && !this.still) p.root.position.x += Math.sin(alarm * 34) * 0.075 * alarm
    }
    this.effects.update(dt, top)
    this.rig.update(dt, this.time)
    this.renderer.render(this.scene, this.rig.camera)
  }
}

export const createBoard: CreateBoard = (options) => new Scene(options)
