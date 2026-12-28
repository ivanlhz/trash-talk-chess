import * as THREE from 'three'
import { BOTTOM, HALF } from './table.ts'

const DEG = Math.PI / 180
const mix = (a: number, b: number, k: number) => a + (b - a) * k

interface Punch { age: number; life: number; power: number; side: number }

/** Cámara que calcula en cada fotograma la distancia exacta para que el tablero entero quepa, sea cual sea el encuadre. */
export class Rig {
  readonly camera = new THREE.PerspectiveCamera(26, 1, 1, 120)
  /** 0 = cine, 1 = cenital. */
  top = 0
  still = false
  private punches: Punch[] = []
  private shakes: { age: number; power: number }[] = []
  private readonly inverse = new THREE.Quaternion()
  private readonly point = new THREE.Vector3()

  /** Acercamiento breve. `side` (-1..1) inclina la mirada hacia la columna de la jugada. */
  punch(power: number, side: number, life = 0.95) { this.punches.push({ age: 0, life, power, side }) }
  shake(power: number) { this.shakes.push({ age: 0, power }) }
  calm() { this.punches = []; this.shakes = [] }

  update(dt: number, time: number) {
    let push = 0, turn = 0, shake = 0
    for (const p of this.punches) {
      p.age += dt
      const k = p.age / p.life
      if (k >= 1) continue
      const level = (k < 0.18 ? Math.sin((k / 0.18) * Math.PI * 0.5) : 0.5 + 0.5 * Math.cos(((k - 0.18) / 0.82) * Math.PI)) * p.power
      push += level
      turn += level * p.side
    }
    for (const s of this.shakes) { s.age += dt; shake += s.power * Math.exp(-s.age * 9) * Math.sin(s.age * 62) }
    this.punches = this.punches.filter((p) => p.age < p.life)
    this.shakes = this.shakes.filter((s) => s.age < 0.6)
    push = Math.min(push, 1.6)

    // En lienzos estrechos manda el ancho: conviene mirar más desde arriba y oscilar menos.
    const narrow = Math.min(1, Math.max(0, (1.35 - this.camera.aspect) / 0.4))
    const cine = 1 - this.top, drift = this.still ? 0 : cine * (1 - narrow * 0.5)
    const azimuth = (Math.sin(time * 0.23) * 7 * drift + turn * 5 * cine) * DEG
    const elevation = mix(46 + narrow * 11 + Math.sin(time * 0.17 + 1) * 2 * drift - push * 5, 90, this.top) * DEG
    const camera = this.camera
    camera.fov = mix(27 + push * 3, 16, this.top)
    camera.rotation.set(-elevation, azimuth, shake * 0.012, 'YXZ')
    camera.quaternion.setFromEuler(camera.rotation)
    this.inverse.copy(camera.quaternion).invert()

    const margin = Math.min(0.975, mix(0.92, 0.96, this.top) + push * 0.06)
    const ky = Math.tan((camera.fov * DEG) / 2) * margin, kx = ky * camera.aspect
    let left = -Infinity, right = -Infinity, low = -Infinity, high = -Infinity
    const include = (x: number, y: number, z: number) => {
      const p = this.point.set(x, y, z).applyQuaternion(this.inverse)
      right = Math.max(right, p.x + kx * p.z); left = Math.max(left, -p.x + kx * p.z)
      high = Math.max(high, p.y + ky * p.z); low = Math.max(low, -p.y + ky * p.z)
    }
    const tall = mix(1.62, 0.5, this.top)
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      include(sx * HALF, BOTTOM, sz * HALF)
      include(sx * HALF, 0.03, sz * HALF)
      include(sx * 3.75, tall, sz * 3.6)
    }
    const distance = Math.max((left + right) / (2 * kx), (low + high) / (2 * ky))
    camera.position.set((right - left) / 2, (high - low) / 2 + shake * 0.05, distance).applyQuaternion(camera.quaternion)
    camera.near = Math.max(0.5, distance - 12)
    camera.far = distance + 16
    camera.updateProjectionMatrix()
  }
}
