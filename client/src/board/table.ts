import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import type { Color } from '../../../shared/types.ts'

export const INK = '#14110f'
export const BONE = '#f6efe2'
const ALERT = '#ff2f1c'
/** Mitad del lado del tablero, marco incluido. */
export const HALF = 4.56
export const BOTTOM = -0.46

export const fileOf = (square: string) => square.charCodeAt(0) - 97
export const rankOf = (square: string) => Number(square[1]) - 1
export const squareX = (square: string) => fileOf(square) - 3.5
export const squareZ = (square: string) => 3.5 - rankOf(square)
export const squareIndex = (square: string) => rankOf(square) * 8 + fileOf(square)

const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v))

export interface Wave { x: number; z: number; color?: THREE.Color; amp: number; speed: number; age: number; life: number; owns?: (x: number, z: number) => boolean }

export function canvasTexture(size: number, draw: (c: CanvasRenderingContext2D, size: number) => void) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const context = canvas.getContext('2d')!
  draw(context, size)
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = 8
  return { texture, redraw() { context.clearRect(0, 0, size, size); draw(context, size); texture.needsUpdate = true } }
}

const STRIP_FRAGMENT = `
  uniform vec3 color; uniform float time, glow, alert;
  varying vec2 vUv;
  void main() {
    float sweep = 0.5 + 0.5 * sin(time * 2.1);
    float comet = exp(-pow((vUv.x - mix(0.04, 0.96, sweep)) * 5.5, 2.0));
    vec3 c = color * (0.62 + glow * (0.25 + 1.5 * comet));
    c = mix(c, vec3(1.0, 0.06, 0.02) * 1.5, alert);
    gl_FragColor = vec4(c, 1.0);
    #include <colorspace_fragment>
  }`

/** Tablero físico: marco, casillas, coordenadas y las marcas que viven sobre ellas. */
export class Table {
  readonly group = new THREE.Group()
  /** Altura de cada casilla en este instante; las piezas en reposo la siguen. */
  readonly heights = new Float32Array(64)
  /** 0 = casilla oculta, 1 = colocada. Lo anima la entrada. */
  readonly rise = new Float32Array(64).fill(1)
  readonly strips: Record<Color, THREE.ShaderMaterial>
  readonly waves: Wave[] = []
  checkSquare: string | null = null
  checkLevel = 0

  private readonly tiles: THREE.InstancedMesh
  private readonly base: THREE.Color[] = []
  /** Conquista final: color que acaba dominando cada casilla y cuánto tarda en llegarle. */
  private readonly claim = Array.from({ length: 64 }, () => ({ color: new THREE.Color(), amount: 0, target: 0, wait: 0 }))
  private readonly tint = Array.from({ length: 64 }, () => ({ color: new THREE.Color(), amount: 0, target: 0 }))
  private readonly alarm: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>
  private readonly corners: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>[]
  private readonly labels: ReturnType<typeof canvasTexture>
  private readonly matrix = new THREE.Matrix4()
  private readonly color = new THREE.Color()
  private readonly glow = new THREE.Color()

  constructor() {
    this.group.add(this.slab())

    const tileMaterial = new THREE.MeshPhysicalMaterial({ roughness: 0.62, clearcoat: 0.12, clearcoatRoughness: 0.4, envMapIntensity: 0.5 })
    tileMaterial.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vTile;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvTile = (instanceMatrix * vec4(position, 1.0)).xyz;')
      // Veta de marquetería, girada en casillas alternas.
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>
          varying vec3 vTile;
          float hash2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
          float noise2(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
            return mix(mix(hash2(i), hash2(i + vec2(1, 0)), f.x), mix(hash2(i + vec2(0, 1)), hash2(i + vec2(1, 1)), f.x), f.y); }`)
        .replace('#include <color_fragment>', `#include <color_fragment>
          vec2 cellId = floor(vTile.xz + 4.0);
          vec2 g = mod(cellId.x + cellId.y, 2.0) > 0.5 ? vTile.xz : vTile.zx;
          g += cellId * 7.3;
          float warp = noise2(g * vec2(1.3, 3.0)) * 1.6;
          float grain = noise2(vec2(g.x * 1.6 + warp, g.y * 26.0 + warp * 5.0)) * 0.6 + noise2(vec2(g.x * 5.0, g.y * 90.0)) * 0.4;
          diffuseColor.rgb *= 0.86 + 0.24 * grain;`)
    }
    this.tiles = new THREE.InstancedMesh(new RoundedBoxGeometry(0.978, 0.16, 0.978, 3, 0.022), tileMaterial, 64)
    this.tiles.receiveShadow = true
    this.tiles.frustumCulled = false
    for (let i = 0; i < 64; i++) {
      const light = ((i >> 3) + (i & 7)) % 2 === 1
      const jitter = ((i * 37) % 11) / 11 - 0.5
      this.base.push(new THREE.Color(light ? '#ae8d60' : '#5e402c').offsetHSL(0, 0, jitter * 0.025))
      this.tiles.setColorAt(i, this.base[i]!)
    }
    this.group.add(this.tiles)

    this.labels = canvasTexture(2048, (c, size) => this.drawLabels(c, size))
    const labels = new THREE.Mesh(
      new THREE.PlaneGeometry(HALF * 2, HALF * 2),
      new THREE.MeshBasicMaterial({ map: this.labels.texture, transparent: true, depthWrite: false, toneMapped: false }),
    )
    labels.rotation.x = -Math.PI / 2
    labels.position.y = 0.034
    this.group.add(labels)
    void document.fonts?.load('800 100px "Archivo Variable"', 'abcdefgh12345678').then((f) => { if (f.length) this.labels.redraw() }).catch(() => {})

    const strip = (color: Color) => {
      const material = new THREE.ShaderMaterial({
        uniforms: { color: { value: new THREE.Color() }, time: { value: 0 }, glow: { value: 0 }, alert: { value: 0 } },
        vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: STRIP_FRAGMENT,
      })
      const side = color === 'w' ? 1 : -1
      const top = new THREE.Mesh(new THREE.PlaneGeometry(8.3, 0.075), material)
      top.rotation.x = -Math.PI / 2
      top.position.set(0, 0.033, side * 4.475)
      const front = new THREE.Mesh(new THREE.PlaneGeometry(8.7, 0.13), material)
      front.position.set(0, -0.2, side * (HALF + 0.004))
      if (side < 0) front.rotation.y = Math.PI
      this.group.add(top, front)
      return material
    }
    this.strips = { w: strip('w'), b: strip('b') }

    const overlay = (texture: THREE.Texture, color: string, y: number) => {
      const mesh = new THREE.Mesh(
        new THREE.PlaneGeometry(1, 1),
        new THREE.MeshBasicMaterial({ map: texture, color, transparent: true, depthWrite: false, toneMapped: false, opacity: 0 }),
      )
      mesh.rotation.x = -Math.PI / 2
      mesh.position.y = y
      mesh.visible = false
      this.group.add(mesh)
      return mesh
    }
    // Jaque: cuatro cuñas que aprietan al rey. La forma lo distingue aunque el rival sea rojo.
    const alarm = canvasTexture(256, (c, s) => {
      const g = c.createRadialGradient(s / 2, s / 2, s * 0.12, s / 2, s / 2, s * 0.68)
      g.addColorStop(0, 'rgba(255,255,255,0.95)'); g.addColorStop(1, 'rgba(255,255,255,0.55)')
      c.fillStyle = g
      c.fillRect(0, 0, s, s)
      c.globalCompositeOperation = 'destination-out'
      c.fillStyle = '#000'
      for (let i = 0; i < 4; i++) {
        c.save(); c.translate(s / 2, s / 2); c.rotate((i * Math.PI) / 2)
        c.beginPath(); c.moveTo(-s * 0.34, -s * 0.44); c.lineTo(s * 0.34, -s * 0.44); c.lineTo(0, -s * 0.36); c.fill(); c.restore()
      }
    })
    this.alarm = overlay(alarm.texture, ALERT, 0.006)
    const frame = canvasTexture(256, (c, s) => {
      c.strokeStyle = '#fff'; c.lineWidth = s * 0.055
      const m = s * 0.075, l = s * 0.26
      for (const [x, y, dx, dy] of [[m, m, 1, 1], [s - m, m, -1, 1], [m, s - m, 1, -1], [s - m, s - m, -1, -1]] as const) {
        c.beginPath(); c.moveTo(x + dx * l, y); c.lineTo(x, y); c.lineTo(x, y + dy * l); c.stroke()
      }
    })
    this.corners = [overlay(frame.texture, BONE, 0.008), overlay(frame.texture, BONE, 0.008)]
  }

  private slab() {
    const group = new THREE.Group()
    const material = new THREE.MeshPhysicalMaterial({ color: '#1a1512', roughness: 0.6, clearcoat: 0.25, clearcoatRoughness: 0.35, envMapIntensity: 0.55 })
    const outline = (half: number, r: number, path: THREE.Path) => {
      path.moveTo(-half + r, -half); path.lineTo(half - r, -half); path.quadraticCurveTo(half, -half, half, -half + r)
      path.lineTo(half, half - r); path.quadraticCurveTo(half, half, half - r, half); path.lineTo(-half + r, half)
      path.quadraticCurveTo(-half, half, -half, half - r); path.lineTo(-half, -half + r); path.quadraticCurveTo(-half, -half, -half + r, -half)
      return path
    }
    const bevel = 0.035
    const extrude = (shape: THREE.Shape, depth: number, y: number) => {
      const g = new THREE.ExtrudeGeometry(shape, { depth: depth - bevel * 2, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 4, curveSegments: 8 })
      g.rotateX(-Math.PI / 2)
      g.translate(0, y + bevel, 0)
      const mesh = new THREE.Mesh(g, material)
      mesh.receiveShadow = true
      group.add(mesh)
    }
    const rim = outline(HALF - bevel, 0.1, new THREE.Shape()) as THREE.Shape
    rim.holes.push(outline(4.02 + bevel, 0.02, new THREE.Path()))
    extrude(rim, 0.03 - BOTTOM, BOTTOM)
    extrude(outline(4.2, 0.05, new THREE.Shape()) as THREE.Shape, 0.28, BOTTOM + 0.02)

    // Sombra que asienta el tablero sobre el territorio.
    const shadow = canvasTexture(256, (c, s) => {
      c.filter = `blur(${s * 0.035}px)`
      c.fillStyle = 'rgba(10,6,4,0.62)'
      const m = s * 0.105
      c.fillRect(m, m, s - m * 2, s - m * 2)
    })
    const plane = new THREE.Mesh(
      new THREE.PlaneGeometry(11.2, 11.2),
      new THREE.MeshBasicMaterial({ map: shadow.texture, transparent: true, depthWrite: false, toneMapped: false }),
    )
    plane.rotation.x = -Math.PI / 2
    plane.position.set(0.08, BOTTOM - 0.01, 0.12)
    plane.renderOrder = -1
    group.add(plane)
    return group
  }

  private drawLabels(c: CanvasRenderingContext2D, size: number) {
    const unit = size / (HALF * 2), mid = size / 2
    c.fillStyle = BONE
    c.font = `800 ${unit * 0.33}px "Archivo Variable", "Arial Black", Arial, sans-serif`
    c.textAlign = 'center'
    c.textBaseline = 'alphabetic'
    const lift = unit * 0.115
    for (let i = 0; i < 8; i++) {
      const along = (i - 3.5) * unit
      const file = String.fromCharCode(97 + i), rank = String(8 - i)
      c.fillText(file, mid + along, mid + 4.235 * unit + lift)
      c.fillText(rank, mid - 4.28 * unit, mid + along + lift)
      c.fillText(rank, mid + 4.28 * unit, mid + along + lift)
    }
  }

  /** Tiñe las dos casillas de la última jugada y las encuadra. */
  mark(from: string | null, to: string | null, color: THREE.Color, instant: boolean) {
    for (const t of this.tint) t.target = 0
    ;[from, to].forEach((square, i) => {
      const corner = this.corners[i]!
      corner.visible = square !== null
      if (!square) return
      const t = this.tint[squareIndex(square)]!
      // Algo más oscuro que el acento: la luz lo devuelve a su tono en vez de lavarlo.
      t.color.copy(color).multiplyScalar(0.62)
      t.target = i ? 0.88 : 0.6
      corner.position.set(squareX(square), corner.position.y, squareZ(square))
      corner.material.opacity = i ? 0.95 : 0.5
    })
    if (instant) for (const t of this.tint) t.amount = t.target
  }

  /** El territorio del desenlace: cada casilla pasa al dueño más cercano, de dentro afuera. */
  conquer(owners: { x: number; z: number; color: THREE.Color }[], delay: number, instant: boolean) {
    this.claim.forEach((c, i) => {
      const x = (i & 7) - 3.5, z = 3.5 - (i >> 3)
      let best = Infinity
      for (const o of owners) {
        const d = Math.hypot(x - o.x, z - o.z)
        if (d < best) { best = d; c.color.copy(o.color).multiplyScalar(0.62) }
      }
      c.target = 0.42
      c.wait = instant ? 0 : delay + best / 10
      if (instant) c.amount = c.target
    })
  }

  release() { for (const c of this.claim) c.amount = c.target = c.wait = 0 }

  wave(wave: Omit<Wave, 'age'>) { this.waves.push({ ...wave, age: 0 }) }

  update(dt: number, time: number, still: boolean) {
    for (let i = this.waves.length - 1; i >= 0; i--) {
      const w = this.waves[i]!
      w.age += dt
      if (w.age > w.life) this.waves.splice(i, 1)
    }
    const ease = still ? 1 : 1 - Math.exp(-dt * 11)
    for (let i = 0; i < 64; i++) {
      const x = (i & 7) - 3.5, z = 3.5 - (i >> 3), t = this.tint[i]!
      t.amount += (t.target - t.amount) * ease
      const claim = this.claim[i]!
      claim.wait -= dt
      if (claim.wait <= 0) claim.amount += (claim.target - claim.amount) * ease * 0.6
      this.color.copy(this.base[i]!).lerp(claim.color, claim.amount).lerp(t.color, t.amount)
      let y = 0
      for (const w of this.waves) {
        if (w.owns && !w.owns(x, z)) continue
        const d = Math.hypot(x - w.x, z - w.z), behind = w.age * w.speed - d
        const fade = 1 - w.age / w.life
        if (behind > 0) y -= w.amp * Math.exp(-behind * 1.1 - d * 0.35) * Math.cos(behind * 2.6) * fade
        if (w.color) this.color.lerp(this.glow.copy(w.color).multiplyScalar(0.7), clamp(1 - Math.abs(behind - 0.7) / 1.1) * 0.9 * Math.min(1, fade * 2) * Math.exp(-d * 0.13))
      }
      this.heights[i] = y
      const rise = this.rise[i]!, s = Math.max(0.0001, rise)
      this.matrix.makeScale(s, s, s).setPosition(x, y - 0.08 - (1 - rise) * 0.7, z)
      this.tiles.setMatrixAt(i, this.matrix)
      this.tiles.setColorAt(i, this.color)
    }
    this.tiles.instanceMatrix.needsUpdate = true
    this.tiles.instanceColor!.needsUpdate = true

    this.checkLevel += ((this.checkSquare ? 1 : 0) - this.checkLevel) * (still ? 1 : 1 - Math.exp(-dt * 14))
    this.alarm.visible = this.checkLevel > 0.02
    if (this.checkSquare) {
      const beat = still ? 0.6 : Math.exp(-((time * 1.35) % 1) * 3.2)
      this.alarm.position.set(squareX(this.checkSquare), 0.006 + Math.max(0, this.heights[squareIndex(this.checkSquare)]!), squareZ(this.checkSquare))
      this.alarm.scale.setScalar(0.96 + beat * 0.1)
      this.alarm.material.opacity = 0.62 + beat * 0.38
    } else this.alarm.material.opacity *= this.checkLevel
    for (const strip of Object.values(this.strips)) strip.uniforms.time!.value = time
  }

  dispose() {
    this.group.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return
      o.geometry.dispose()
      const material = o.material as THREE.Material & { map?: THREE.Texture | null }
      material.map?.dispose()
      material.dispose()
    })
    this.tiles.dispose()
  }
}
