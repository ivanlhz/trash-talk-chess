import * as THREE from 'three'
import type { Color, Quality } from '../../../shared/types.ts'
import type { PieceModel } from './geometry.ts'
import { BONE, HALF, INK, canvasTexture, squareX, squareZ } from './table.ts'

type Seal = Exclude<Quality, 'good'>
const SEALS: Record<Seal, { color: string; text: string; ink: string }> = {
  brilliant: { color: '#12b5a6', text: '!!', ink: INK },
  best: { color: '#6cb52d', text: '', ink: INK },
  inaccuracy: { color: '#f5c518', text: '?!', ink: INK },
  mistake: { color: '#f47a1f', text: '?', ink: INK },
  blunder: { color: '#d3201a', text: '??', ink: BONE },
}

/** Cada sello tiene silueta propia: se reconoce sin leerlo y sin depender del color. */
function sealPath(c: CanvasRenderingContext2D, quality: Seal, r: number) {
  c.beginPath()
  const polar = (n: number, radius: (i: number) => number, turn = -Math.PI / 2) => {
    for (let i = 0; i < n; i++) {
      const a = turn + (i / n) * Math.PI * 2
      c.lineTo(Math.cos(a) * radius(i), Math.sin(a) * radius(i))
    }
  }
  if (quality === 'brilliant') polar(24, (i) => r * (i % 2 ? 0.79 : 1))
  else if (quality === 'best') c.arc(0, 0, r * 0.88, 0, Math.PI * 2)
  else if (quality === 'inaccuracy') { c.moveTo(0, -r * 0.95); c.lineTo(r * 1.0, r * 0.76); c.lineTo(-r * 1.0, r * 0.76) }
  else if (quality === 'mistake') polar(4, () => r * 1.02)
  else polar(18, (i) => r * (i % 2 ? 0.68 + ((i * 5) % 7) * 0.02 : 0.88 + ((i * 7) % 5) * 0.035), -1.3)
  c.closePath()
}

function sealTexture(quality: Seal) {
  const { color, text, ink } = SEALS[quality]
  return canvasTexture(256, (c, s) => {
    c.save()
    c.translate(s / 2, s / 2)
    const r = s * 0.42
    c.lineJoin = 'round'
    sealPath(c, quality, r)
    c.lineWidth = s * 0.1; c.strokeStyle = INK; c.stroke()
    c.lineWidth = s * 0.045; c.strokeStyle = BONE; c.stroke()
    c.fillStyle = color; c.fill()
    c.fillStyle = ink
    if (quality === 'best') {
      c.beginPath()
      for (let i = 0; i < 10; i++) {
        const a = -Math.PI / 2 + (i / 10) * Math.PI * 2, q = r * (i % 2 ? 0.26 : 0.62)
        c.lineTo(Math.cos(a) * q, Math.sin(a) * q)
      }
      c.fill()
    } else {
      c.font = `900 ${s * (quality === 'inaccuracy' ? 0.36 : 0.5)}px "Archivo Variable", "Arial Black", Arial, sans-serif`
      c.textAlign = 'center'; c.textBaseline = 'alphabetic'
      const m = c.measureText(text)
      c.fillText(text, 0, (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2 + (quality === 'inaccuracy' ? s * 0.1 : 0))
    }
    c.restore()
  })
}

const outBack = (k: number) => 1 + 2.7 * (k - 1) ** 3 + 1.7 * (k - 1) ** 2

interface Body {
  mesh: THREE.Mesh | null; slot: number; size: THREE.Vector3
  at: THREE.Vector3; velocity: THREE.Vector3; turn: THREE.Quaternion; axis: THREE.Vector3; spin: number; age: number; life: number
}
interface Ring { mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>; age: number; life: number; from: number; to: number; opacity: number }

const BITS = 220

export class Effects {
  readonly group = new THREE.Group()
  readonly flash = new THREE.PointLight('#fff', 0, 5, 1.6)
  private bodies: Body[] = []
  private rings: Ring[] = []
  private readonly bits: Record<Color, THREE.InstancedMesh>
  private readonly nextBit: Record<Color, number> = { w: 0, b: 0 }
  private readonly shells: Record<Color, THREE.MeshPhysicalMaterial>
  private readonly plane = new THREE.PlaneGeometry(1, 1)
  private readonly seals: Record<Seal, THREE.Texture>
  private readonly seal: THREE.Sprite
  private sealAge = 0
  private gone = false
  private readonly sealSpot = new THREE.Vector3()
  private readonly ringTexture: THREE.Texture
  private readonly rayTexture: THREE.Texture
  private readonly crackTexture: THREE.Texture
  private readonly crack: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>
  private readonly matrix = new THREE.Matrix4()
  private readonly step = new THREE.Quaternion()

  constructor(materials: Record<Color, THREE.MeshPhysicalMaterial>, shells: Record<Color, THREE.MeshPhysicalMaterial>) {
    this.shells = shells
    const bit = new THREE.DodecahedronGeometry(1, 0)
    const pos = bit.getAttribute('position')
    // Deforma por posición (no por índice) para que las caras sigan cerradas.
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i), k = 0.75 + 0.45 * Math.abs(Math.sin(x * 5.1 + y * 9.7 + z * 3.3))
      pos.setXYZ(i, x * k, y * k * 0.8, z * k)
    }
    bit.computeVertexNormals()
    bit.setAttribute('color', new THREE.BufferAttribute(new Float32Array(pos.count * 3).fill(0.92), 3))
    const pool = (color: Color) => {
      const mesh = new THREE.InstancedMesh(bit, materials[color], BITS)
      mesh.frustumCulled = false
      mesh.castShadow = true
      this.matrix.makeScale(0, 0, 0)
      for (let i = 0; i < BITS; i++) mesh.setMatrixAt(i, this.matrix)
      this.group.add(mesh)
      return mesh
    }
    this.bits = { w: pool('w'), b: pool('b') }
    this.group.add(this.flash)

    this.seals = {
      brilliant: sealTexture('brilliant').texture, best: sealTexture('best').texture, inaccuracy: sealTexture('inaccuracy').texture,
      mistake: sealTexture('mistake').texture, blunder: sealTexture('blunder').texture,
    }
    void document.fonts?.load('900 100px "Archivo Variable"', '!?').then((fonts) => {
      if (!fonts.length || this.gone) return
      for (const q of Object.keys(SEALS) as Seal[]) {
        const shown = this.seal.material.map === this.seals[q]
        this.seals[q].dispose()
        this.seals[q] = sealTexture(q).texture
        if (shown) this.seal.material.map = this.seals[q]
      }
    }).catch(() => {})
    this.seal = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.seals.best, transparent: true, depthTest: false, depthWrite: false, toneMapped: false }))
    this.seal.renderOrder = 20
    this.seal.visible = false
    this.group.add(this.seal)

    this.ringTexture = canvasTexture(256, (c, s) => {
      const g = c.createRadialGradient(s / 2, s / 2, s * 0.3, s / 2, s / 2, s * 0.5)
      g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(0.72, 'rgba(255,255,255,0.9)')
      g.addColorStop(0.86, 'rgba(255,255,255,1)'); g.addColorStop(0.92, 'rgba(255,255,255,0)')
      c.fillStyle = g; c.fillRect(0, 0, s, s)
    }).texture
    this.rayTexture = canvasTexture(256, (c, s) => {
      c.translate(s / 2, s / 2); c.fillStyle = '#fff'
      for (let i = 0; i < 14; i++) {
        c.rotate((Math.PI * 2) / 14)
        const long = i % 2 ? 0.49 : 0.4
        c.beginPath(); c.moveTo(-s * 0.018, -s * 0.24); c.lineTo(0, -s * long); c.lineTo(s * 0.018, -s * 0.24); c.closePath(); c.fill()
      }
      c.setTransform(1, 0, 0, 1, 0, 0)
    }).texture
    this.crackTexture = canvasTexture(256, (c, s) => {
      c.translate(s / 2, s / 2); c.strokeStyle = '#120806'; c.lineCap = 'round'
      for (let i = 0; i < 9; i++) {
        let a = i * 0.698 + Math.sin(i * 9.1) * 0.25, x = 0, y = 0
        const reach = 4 + (i * 3) % 3
        for (let j = 0; j < reach; j++) {
          c.lineWidth = s * 0.022 * (1 - j / (reach + 1))
          c.beginPath(); c.moveTo(x, y)
          a += Math.sin(i * 5.3 + j * 7.7) * 0.55
          x += Math.cos(a) * s * 0.095; y += Math.sin(a) * s * 0.095
          c.lineTo(x, y); c.stroke()
          if (j === 2) { c.beginPath(); c.moveTo(x, y); c.lineTo(x + Math.cos(a + 0.9) * s * 0.09, y + Math.sin(a + 0.9) * s * 0.09); c.stroke() }
        }
      }
      c.setTransform(1, 0, 0, 1, 0, 0)
    }).texture
    this.crack = new THREE.Mesh(this.plane, new THREE.MeshBasicMaterial({ map: this.crackTexture, transparent: true, depthWrite: false, opacity: 0.85 }))
    this.crack.rotation.x = -Math.PI / 2
    this.crack.scale.setScalar(0.98)
    this.crack.visible = false
    this.group.add(this.crack)
  }

  /** La pieza estalla: trozos de su propia malla y esquirlas macizas, empujados en la dirección del golpe. */
  shatter(model: PieceModel, color: Color, source: THREE.Object3D, push: THREE.Vector3) {
    source.updateWorldMatrix(true, false)
    const origin = new THREE.Vector3(), rotation = new THREE.Quaternion(), scale = new THREE.Vector3()
    source.matrixWorld.decompose(origin, rotation, scale)
    const launch = (local: THREE.Vector3, energy: number) => {
      const out = local.clone().setY(0)
      if (out.lengthSq() < 1e-4) out.set(Math.random() - 0.5, 0, Math.random() - 0.5)
      return out.normalize().multiplyScalar(energy * (0.7 + Math.random() * 1.3)).addScaledVector(push, 0.7 + Math.random() * 1.3)
        .setY(1.4 + Math.random() * 2.6 + local.y * 1.2)
    }
    const add = (mesh: THREE.Mesh | null, slot: number, local: THREE.Vector3, size: THREE.Vector3, energy: number) => {
      const offset = local.clone().multiply(scale).applyQuaternion(rotation)
      this.bodies.push({
        mesh, slot, size, at: offset.clone().add(origin), velocity: launch(offset, energy), turn: rotation.clone(),
        axis: new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize(),
        spin: 5 + Math.random() * 11, age: 0, life: 0.85 + Math.random() * 0.33,
      })
    }
    for (const chunk of model.chunks) {
      const mesh = new THREE.Mesh(chunk.geometry, this.shells[color])
      mesh.castShadow = true
      this.group.add(mesh)
      add(mesh, -1, chunk.center, scale.clone(), 1.2)
    }
    for (let i = 0; i < 46; i++) {
      const y = Math.random() ** 1.3 * model.height, a = Math.random() * Math.PI * 2, r = Math.random() * model.radius * (y < 0.2 ? 0.9 : 0.4)
      const s = 0.022 + Math.random() ** 2 * 0.07
      const slot = this.nextBit[color] + (color === 'w' ? 0 : BITS)
      this.nextBit[color] = (this.nextBit[color] + 1) % BITS
      this.bodies = this.bodies.filter((b) => b.mesh || b.slot !== slot)
      add(null, slot, new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r), new THREE.Vector3(s, s, s), 2)
    }
  }

  ring(square: string, color: THREE.ColorRepresentation, to: number, life = 0.5, opacity = 0.9, rays = false) {
    const mesh = new THREE.Mesh(this.plane, new THREE.MeshBasicMaterial({
      map: rays ? this.rayTexture : this.ringTexture, color, transparent: true, depthWrite: false, toneMapped: false,
    }))
    mesh.rotation.x = -Math.PI / 2
    mesh.position.set(squareX(square), 0.05 + this.rings.length * 0.002, squareZ(square))
    mesh.scale.setScalar(0.01)
    this.group.add(mesh)
    this.rings.push({ mesh, age: 0, life, from: 0.5, to, opacity })
  }

  spark(square: string, color: THREE.ColorRepresentation, power: number) {
    this.flash.color.set(color)
    this.flash.position.set(squareX(square), 0.9, squareZ(square))
    this.flash.intensity = power
  }

  stamp(quality: Seal, square: string, height: number, still: boolean) {
    this.seal.material.map = this.seals[quality]
    this.seal.visible = true
    this.sealAge = still ? 9 : 0
    this.sealSpot.set(squareX(square), height, squareZ(square))
    this.crack.visible = quality === 'blunder'
    this.crack.position.set(squareX(square), 0.012, squareZ(square))
  }

  unstamp() { this.seal.visible = false; this.crack.visible = false }

  update(dt: number, top: number) {
    if (this.seal.visible) {
      this.sealAge += dt
      const k = Math.min(1, this.sealAge / 0.32)
      this.seal.scale.setScalar(0.72 * (1 - top * 0.32) * (k < 1 ? 0.3 + 0.7 * outBack(k) + (1 - k) * 1.1 : 1))
      this.seal.material.opacity = Math.min(1, k * 2.5)
      this.seal.material.rotation = (1 - k) * -0.7
      const p = this.sealSpot
      this.seal.position.set(p.x + 0.4 + top * 0.02, p.y * (1 - top) + top * 0.6, p.z - top * 0.42)
    }
    this.flash.intensity *= Math.exp(-dt * 9)
    if (this.flash.intensity < 0.02) this.flash.intensity = 0

    this.rings = this.rings.filter((r) => {
      r.age += dt
      const k = r.age / r.life
      if (k >= 1) { this.group.remove(r.mesh); r.mesh.material.dispose(); return false }
      r.mesh.scale.setScalar(r.from + (r.to - r.from) * (1 - (1 - k) ** 3))
      r.mesh.material.opacity = r.opacity * (1 - k) ** 1.4
      return true
    })

    const step = Math.min(dt, 0.04)
    this.bodies = this.bodies.filter((b) => {
      b.age += dt
      const left = 1 - b.age / b.life
      const fade = left <= 0 ? 0 : Math.min(1, left * 3.2)
      b.velocity.y -= 13 * step
      b.at.addScaledVector(b.velocity, step)
      const over = Math.abs(b.at.x) < HALF && Math.abs(b.at.z) < HALF
      if (over && b.at.y < 0.05 && b.velocity.y < 0) {
        b.at.y = 0.05
        b.velocity.multiplyScalar(0.55)
        b.velocity.y *= -0.7
        b.spin *= 0.6
      }
      b.turn.premultiply(this.step.setFromAxisAngle(b.axis, b.spin * step))
      if (b.mesh) {
        b.mesh.position.copy(b.at)
        b.mesh.quaternion.copy(b.turn)
        b.mesh.scale.copy(b.size).multiplyScalar(fade)
      } else {
        const pool = b.slot < BITS ? this.bits.w : this.bits.b
        this.matrix.compose(b.at, b.turn, new THREE.Vector3().copy(b.size).multiplyScalar(fade))
        pool.setMatrixAt(b.slot % BITS, this.matrix)
        pool.instanceMatrix.needsUpdate = true
      }
      if (left > 0) return true
      if (b.mesh) this.group.remove(b.mesh)
      return false
    })
  }

  /** Retira lo pasajero (trozos, ondas); el sello se queda. */
  clear() {
    for (const b of this.bodies) { b.life = 0 }
    for (const r of this.rings) r.life = 0
    this.update(0.001, 0)
    this.flash.intensity = 0
  }

  dispose() {
    this.gone = true
    this.clear()
    this.bits.w.geometry.dispose()
    this.bits.w.dispose(); this.bits.b.dispose()
    this.plane.dispose()
    this.crack.material.dispose()
    this.seal.material.dispose()
    for (const t of [...Object.values(this.seals), this.ringTexture, this.rayTexture, this.crackTexture]) t.dispose()
  }
}
