import * as THREE from 'three'
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

export type PieceType = 'p' | 'n' | 'b' | 'r' | 'q' | 'k'

export interface PieceModel {
  body: THREE.BufferGeometry
  /** Banda de la base, del color del rival que mueve la pieza. */
  band: THREE.BufferGeometry
  chunks: { geometry: THREE.BufferGeometry; center: THREE.Vector3 }[]
  height: number
  radius: number
}

/** [radio, altura, redondeo de la esquina] */
type ProfilePoint = [number, number, number?]
type Point2 = [number, number]

const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v))
const mix = (a: number, b: number, k: number) => a + (b - a) * k

// --- torneado -----------------------------------------------------------------

/** Redondea cada esquina: el redondeo pequeño da un canto y el grande, una curva de torno. */
function turn(points: ProfilePoint[]): THREE.Vector2[] {
  const out: THREE.Vector2[] = []
  points.forEach(([x, y, r = 0], i) => {
    const prev = points[i - 1], next = points[i + 1]
    if (!r || !prev || !next) return void out.push(new THREE.Vector2(x, y))
    const corner = new THREE.Vector2(x, y)
    const toPrev = new THREE.Vector2(prev[0] - x, prev[1] - y), toNext = new THREE.Vector2(next[0] - x, next[1] - y)
    const a = corner.clone().add(toPrev.clone().setLength(Math.min(r, toPrev.length() * 0.49)))
    const b = corner.clone().add(toNext.clone().setLength(Math.min(r, toNext.length() * 0.49)))
    const steps = r > 0.05 ? 12 : 5
    for (let s = 0; s <= steps; s++) {
      const t = s / steps, u = 1 - t
      out.push(new THREE.Vector2(u * u * a.x + 2 * u * t * x + t * t * b.x, u * u * a.y + 2 * u * t * y + t * t * b.y))
    }
  })
  return out
}

function ball(cy: number, r: number, neck: number): ProfilePoint[] {
  const start = -Math.acos(clamp(neck / r)), out: ProfilePoint[] = []
  for (let i = 0; i <= 18; i++) {
    const a = mix(start, Math.PI / 2, i / 18)
    out.push([Math.max(0, Math.cos(a) * r), cy + Math.sin(a) * r])
  }
  return out
}

/** Oscurece las gargantas del perfil: hace legibles los volúmenes incluso en miniatura. */
function paint(geometry: THREE.BufferGeometry, occlusion: (x: number, y: number, z: number, i: number) => number) {
  const pos = geometry.getAttribute('position')
  const colors = new Float32Array(pos.count * 3)
  for (let i = 0; i < pos.count; i++) {
    const ao = clamp(1 - occlusion(pos.getX(i), pos.getY(i), pos.getZ(i), i), 0.12, 1)
    colors.set([ao ** 0.75, ao ** 1.05, ao ** 1.35], i * 3)
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3))
  geometry.deleteAttribute('uv')
  return geometry
}

function lathe(points: ProfilePoint[], segments = 56) {
  const profile = turn(points)
  return paint(new THREE.LatheGeometry(profile, segments), (x, y, z) => {
    const r = Math.hypot(x, z)
    let hidden = 0
    for (const q of profile) {
      const dy = Math.abs(q.y - y)
      if (dy < 0.16 && q.x > r) hidden = Math.max(hidden, (q.x - r) / (dy + 0.05))
    }
    return clamp(hidden * 0.34, 0, 0.72) + clamp((0.04 - y) * 8, 0, 0.25)
  })
}

/** Basa común de todas las piezas; la banda de color va en la garganta. */
const foot = (R: number): ProfilePoint[] => [
  [0, 0], [R, 0, 0.012], [R, 0.045, 0.01], [R * 0.94, 0.05, 0.004], [R * 0.94, 0.12, 0.004],
  [R * 0.97, 0.125, 0.008], [R * 0.95, 0.155, 0.02], [R * 0.76, 0.185, 0.03], [R * 0.7, 0.215, 0.02],
]

const band = (R: number) => {
  const g = new THREE.LatheGeometry(turn([[R * 0.9, 0.046], [R * 1.005, 0.048, 0.012], [R * 1.005, 0.122, 0.012], [R * 0.9, 0.124]]), 56)
  g.deleteAttribute('uv')
  return g
}

function extruded(shape: THREE.Shape, depth: number, bevel: number, curveSegments = 10) {
  const g = new THREE.ExtrudeGeometry(shape, {
    depth: depth - bevel * 2, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 3, curveSegments,
  })
  g.translate(0, 0, bevel - depth / 2)
  return g
}

const indexed = (g: THREE.BufferGeometry) => {
  if (g.index) return g
  g.deleteAttribute('uv')
  return mergeVertices(g, 1e-4)
}

const join = (parts: THREE.BufferGeometry[]) => {
  const merged = mergeGeometries(parts.map(indexed))
  if (!merged) throw new Error('No se pudo unir la geometría de la pieza')
  return merged
}

// --- escultura por campo de distancia -------------------------------------------

type Field = (x: number, y: number, z: number) => number

function polygonDistance(poly: Point2[], x: number, y: number) {
  let best = Infinity, sign = 1
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [ax, ay] = poly[i]!, [bx, by] = poly[j]!
    const ex = bx - ax, ey = by - ay, wx = x - ax, wy = y - ay
    const t = clamp((wx * ex + wy * ey) / (ex * ex + ey * ey))
    const dx = wx - ex * t, dy = wy - ey * t, d = dx * dx + dy * dy
    if (d < best) best = d
    const c1 = y >= ay, c2 = y < by, c3 = ex * wy > ey * wx
    if ((c1 && c2 && c3) || (!c1 && !c2 && !c3)) sign = -sign
  }
  return sign * Math.sqrt(best)
}

function pathDistance(path: Point2[], x: number, y: number): [distance: number, along: number] {
  let best = Infinity, along = 0
  for (let i = 0; i < path.length - 1; i++) {
    const [ax, ay] = path[i]!, [bx, by] = path[i + 1]!
    const ex = bx - ax, ey = by - ay
    const t = clamp(((x - ax) * ex + (y - ay) * ey) / (ex * ex + ey * ey))
    const dx = x - ax - ex * t, dy = y - ay - ey * t, d = dx * dx + dy * dy
    if (d < best) { best = d; along = (i + t) / (path.length - 1) }
  }
  return [Math.sqrt(best), along]
}

const smoothUnion = (a: number, b: number, k: number) => {
  const h = clamp(0.5 + (0.5 * (b - a)) / k)
  return mix(b, a, h) - k * h * (1 - h)
}
const smoothCut = (a: number, b: number, k: number) => -smoothUnion(-a, b, k)
/** Intersección con canto redondeado de radio r. */
const roundedMax = (a: number, b: number, r: number) =>
  Math.hypot(Math.max(a + r, 0), Math.max(b + r, 0)) + Math.min(Math.max(a + r, b + r), 0) - r

const spline = (points: Point2[], closed: boolean, samples: number): Point2[] =>
  new THREE.CatmullRomCurve3(points.map(([x, y]) => new THREE.Vector3(x, y, 0)), closed, 'centripetal')
    .getPoints(samples).slice(0, closed ? -1 : undefined).map((p): Point2 => [p.x, p.y])

/** Convierte un campo de distancia en malla suave (redes de superficie), con normales y oclusión del propio campo. */
function sculpt(field: Field, min: THREE.Vector3, max: THREE.Vector3, cell: number) {
  const n = [max.x - min.x, max.y - min.y, max.z - min.z].map((s) => Math.ceil(s / cell) + 1) as [number, number, number]
  const stride = [1, n[0], n[0] * n[1]] as const
  const values = new Float32Array(n[0] * n[1] * n[2])
  // z en el bucle interior: el campo reutiliza el cálculo 2D de cada columna.
  for (let j = 0; j < n[1]; j++) for (let i = 0; i < n[0]; i++) for (let k = 0; k < n[2]; k++) {
    values[i + j * stride[1] + k * stride[2]] = field(min.x + i * cell, min.y + j * cell, min.z + k * cell)
  }
  const ids = new Int32Array(values.length).fill(-1), positions: number[] = []
  const corner = [0, 1, 2, 3, 4, 5, 6, 7].map((c) => (c & 1) + ((c >> 1) & 1) * stride[1] + ((c >> 2) & 1) * stride[2])
  for (let k = 0; k < n[2] - 1; k++) for (let j = 0; j < n[1] - 1; j++) for (let i = 0; i < n[0] - 1; i++) {
    const at = i + j * stride[1] + k * stride[2]
    let sx = 0, sy = 0, sz = 0, hits = 0
    for (let c = 0; c < 8; c++) for (const bit of [1, 2, 4]) {
      if (c & bit) continue
      const a = values[at + corner[c]!]!, b = values[at + corner[c | bit]!]!
      if (a < 0 === b < 0) continue
      const t = a / (a - b)
      sx += (c & 1) + (bit === 1 ? t : 0); sy += ((c >> 1) & 1) + (bit === 2 ? t : 0); sz += ((c >> 2) & 1) + (bit === 4 ? t : 0)
      hits++
    }
    if (!hits) continue
    ids[at] = positions.length / 3
    positions.push(min.x + (i + sx / hits) * cell, min.y + (j + sy / hits) * cell, min.z + (k + sz / hits) * cell)
  }
  const index: number[] = []
  for (let k = 1; k < n[2] - 1; k++) for (let j = 1; j < n[1] - 1; j++) for (let i = 1; i < n[0] - 1; i++) {
    const at = i + j * stride[1] + k * stride[2]
    for (let u = 0; u < 3; u++) {
      const inside = values[at]! < 0
      if (inside === values[at + stride[u]!]! < 0) continue
      const v = stride[(u + 1) % 3]!, w = stride[(u + 2) % 3]!
      const a = ids[at - v - w]!, b = ids[at - w]!, c = ids[at]!, d = ids[at - v]!
      if (inside) index.push(a, b, c, a, c, d)
      else index.push(a, c, b, a, d, c)
    }
  }
  const count = positions.length / 3, normals = new Float32Array(positions.length), shade = new Float32Array(count)
  const e = cell * 0.8
  for (let i = 0; i < count; i++) {
    const x = positions[i * 3]!, y = positions[i * 3 + 1]!, z = positions[i * 3 + 2]!
    const g = new THREE.Vector3(
      field(x + e, y, z) - field(x - e, y, z), field(x, y + e, z) - field(x, y - e, z), field(x, y, z + e) - field(x, y, z - e),
    ).normalize()
    normals.set([g.x, g.y, g.z], i * 3)
    const near = field(x + g.x * 0.025, y + g.y * 0.025, z + g.z * 0.025) / 0.025
    const far = field(x + g.x * 0.08, y + g.y * 0.08, z + g.z * 0.08) / 0.08
    shade[i] = clamp(1 - near) * 0.75 + clamp(1 - far) * 0.6
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3))
  geometry.setIndex(index)
  return paint(geometry, (_x, _y, _z, i) => shade[i]!)
}

/** Caballo mirando a +x. Cuello, cabeza, crin y orejas se funden para que haya quijada, cuenca y hocico de verdad. */
function horse() {
  const neck = spline([
    [-0.215, 0.17], [-0.25, 0.3], [-0.245, 0.45], [-0.2, 0.6], [-0.13, 0.73], [-0.05, 0.825], [0.03, 0.85],
    [0.09, 0.78], [0.1, 0.66], [0.055, 0.54], [0.05, 0.46], [0.1, 0.37], [0.165, 0.285], [0.195, 0.21], [0.19, 0.17],
  ], true, 60)
  const head = spline([
    [-0.045, 0.79], [0.01, 0.868], [0.075, 0.862], [0.13, 0.79], [0.19, 0.705], [0.255, 0.62], [0.31, 0.555], [0.335, 0.5],
    [0.318, 0.45], [0.27, 0.428], [0.225, 0.445], [0.175, 0.488], [0.115, 0.505], [0.045, 0.52], [-0.02, 0.585], [-0.055, 0.69],
  ], true, 60)
  const crest = spline([[-0.2, 0.25], [-0.243, 0.36], [-0.235, 0.49], [-0.19, 0.625], [-0.12, 0.745], [-0.045, 0.835], [0.03, 0.885]], false, 32)
  const mouth: Point2[] = [[0.34, 0.482], [0.275, 0.487], [0.225, 0.515]]

  let kx = NaN, ky = NaN, dNeck = 0, dHead = 0, dMane = 0, dMouth = 0, tNeck = 0, tHead = 0, tMane = 0
  return sculpt((x, y, z) => {
    if (x !== kx || y !== ky) {
      kx = x; ky = y
      dNeck = polygonDistance(neck, x, y)
      dHead = polygonDistance(head, x, y)
      const up = clamp((y - 0.17) / 0.66)
      tNeck = mix(0.2, 0.088, up ** 0.7)
      // Eje de la cabeza, de la nuca al hocico.
      const s = clamp(((x - 0.03) * 0.27 - (y - 0.8) * 0.33) / (0.27 ** 2 + 0.33 ** 2))
      tHead = mix(0.112, 0.066, Math.min(1, s * 1.25)) + 0.014 * Math.exp(-(((s - 0.95) / 0.12) ** 2))
      const [d, along] = pathDistance(crest, x, y)
      const lock = Math.abs(Math.sin(along * Math.PI * 7 + d * 16))
      dMane = d - (0.04 + 0.03 * lock) * Math.sin(Math.PI * clamp(along * 0.86 + 0.1)) ** 0.4
      tMane = 0.045 + 0.028 * lock
      dMouth = pathDistance(mouth, x, y)[0]
    }
    const az = Math.abs(z)
    let f = roundedMax(dNeck, az - tNeck, Math.min(0.1, tNeck * 0.92))
    // Quijada redonda y pómulo.
    let skull = roundedMax(dHead, az - tHead, 0.05)
    skull = smoothUnion(skull, (Math.hypot((x - 0.055) / 0.1, (y - 0.63) / 0.105, az / 0.13) - 1) * 0.1, 0.02)
    skull = smoothUnion(skull, (Math.hypot((x - 0.115) / 0.05, (y - 0.765) / 0.03, (az - 0.088) / 0.025) - 1) * 0.027, 0.02)
    skull = smoothCut(skull, Math.hypot(x - 0.128, (y - 0.722) * 1.25, az - 0.118) - 0.03, 0.012)
    skull = Math.min(skull, Math.hypot(x - 0.122, y - 0.722, az - 0.086) - 0.024)
    skull = smoothCut(skull, (Math.hypot((x - 0.302) / 0.02, (y - 0.527) / 0.013, (az - 0.078) / 0.026) - 1) * 0.013, 0.008)
    skull = smoothCut(skull, Math.max(dMouth - 0.008, 0.035 - az), 0.008)
    f = smoothUnion(f, skull, 0.018)
    f = smoothUnion(f, roundedMax(dMane, az - tMane, 0.03), 0.008)
    // Orejas: gotas inclinadas hacia delante, ahuecadas por dentro.
    const h = clamp((y - 0.83) / 0.145), ex = x - 0.012 - h * 0.022, ez = az - 0.05 - h * 0.016
    const leaf = 0.046 * Math.sqrt(1 - h) * (0.75 + 0.6 * h * (1 - h)) + 0.002
    let ear = Math.max(Math.hypot(ex, ez * 1.35) - leaf, y - 0.975, 0.8 - y)
    ear = smoothCut(ear, (Math.hypot((ex - 0.036) / 0.026, (y - 0.905) / 0.045, ez / 0.017) - 1) * 0.017, 0.006)
    return smoothUnion(f, ear, 0.016)
  }, new THREE.Vector3(-0.34, 0.15, -0.23), new THREE.Vector3(0.37, 1.04, 0.23), 0.0112)
}

/** Mitra del alfil con su corte inclinado. */
function mitre() {
  const outline = turn([[0, 0.7], [0.09, 0.7], [0.158, 0.8, 0.07], [0.135, 0.92, 0.1], [0.03, 1.045, 0.03], [0, 1.05]]).map((p): Point2 => [p.x, p.y])
  // El contorno se cierra con su reflejo; los puntos del eje no se repiten.
  const poly = [...outline, ...outline.slice(1, -1).map(([x, y]): Point2 => [-x, y]).reverse()]
  return sculpt((x, y, z) => {
    const body = polygonDistance(poly, Math.hypot(x, z), y)
    const px = x - 0.075, py = y - 0.9
    const across = Math.abs(px * 0.8 - py * 0.6) - 0.019, along = 0.055 - (px * 0.6 + py * 0.8) - 0.09
    return smoothCut(body, Math.max(across, along), 0.006)
  }, new THREE.Vector3(-0.19, 0.68, -0.19), new THREE.Vector3(0.19, 1.07, 0.19), 0.0125)
}

// --- piezas --------------------------------------------------------------------

const flat = (g: THREE.BufferGeometry, floor: number) => paint(g, (_x, y) => clamp((floor + 0.04 - y) * 8, 0, 0.35))

function shape(type: PieceType): { body: THREE.BufferGeometry; radius: number } {
  if (type === 'p') {
    const R = 0.285
    return { radius: R, body: lathe([...foot(R), [0.105, 0.35, 0.13], [0.09, 0.43, 0.02], [0.165, 0.45, 0.012], [0.165, 0.482, 0.012], [0.09, 0.5, 0.008], ...ball(0.61, 0.142, 0.085)]) }
  }
  if (type === 'r') {
    const R = 0.33
    const body = lathe([
      ...foot(R), [0.185, 0.34, 0.14], [0.172, 0.58, 0.1], [0.225, 0.625, 0.03], [0.235, 0.645, 0.008], [0.272, 0.66, 0.012],
      [0.272, 0.77, 0.004], [0.185, 0.77, 0.004], [0.178, 0.72, 0.01], [0, 0.715],
    ])
    const merlons = Array.from({ length: 6 }, (_, i) => {
      const s = new THREE.Shape(), half = 0.33
      s.absarc(0, 0, 0.264, -half, half, false)
      s.absarc(0, 0, 0.193, half, -half, true)
      s.closePath()
      const g = extruded(s, 0.12, 0.008)
      g.rotateX(-Math.PI / 2)
      g.rotateY((i / 6) * Math.PI * 2 + Math.PI / 6)
      g.translate(0, 0.825, 0)
      return flat(g, 0.77)
    })
    return { radius: R, body: join([body, ...merlons]) }
  }
  if (type === 'n') {
    const R = 0.325
    const plinth = lathe([...foot(R).slice(0, -2), [R * 0.86, 0.175, 0.02], [R * 0.8, 0.195, 0.02], [0, 0.2]])
    return { radius: R, body: join([plinth, horse()]) }
  }
  if (type === 'b') {
    const R = 0.315
    const stem = lathe([
      ...foot(R), [0.115, 0.4, 0.2], [0.092, 0.61, 0.05], [0.18, 0.63, 0.012], [0.18, 0.662, 0.012], [0.12, 0.675, 0.008],
      [0.138, 0.69, 0.008], [0.138, 0.706, 0.008], [0.08, 0.715], [0, 0.716],
    ])
    const finial = lathe(ball(1.075, 0.042, 0.02), 24)
    return { radius: R, body: join([stem, mitre(), finial]) }
  }
  const R = type === 'q' ? 0.35 : 0.36
  const collar = (y: number): ProfilePoint[] => [
    [0.125, 0.46, 0.24], [0.105, y, 0.1], [0.205, y + 0.025, 0.012], [0.205, y + 0.06, 0.012], [0.125, y + 0.075, 0.008],
    [0.158, y + 0.092, 0.01], [0.158, y + 0.112, 0.01], [0.105, y + 0.128, 0.01],
  ]
  if (type === 'q') {
    const cup = lathe([
      ...foot(R), ...collar(0.76), [0.115, 0.95, 0.05], [0.222, 1.13, 0.02], [0.205, 1.15, 0.008], [0.165, 1.105, 0.03], [0.14, 1.12, 0.03],
      [0.08, 1.165, 0.04], [0.035, 1.175, 0.004], ...ball(1.215, 0.052, 0.03),
    ], 80)
    const pearls = Array.from({ length: 10 }, (_, i) => {
      const a = (i / 10) * Math.PI * 2
      const g = new THREE.SphereGeometry(0.036, 14, 10)
      g.scale(1, 1.15, 1)
      g.translate(Math.cos(a) * 0.208, 1.152, Math.sin(a) * 0.208)
      return flat(g, 1.1)
    })
    return { radius: R, body: join([cup, ...pearls]) }
  }
  const cup = lathe([
    ...foot(R), ...collar(0.82), [0.118, 0.99, 0.05], [0.188, 1.165, 0.015], [0.188, 1.195, 0.012], [0.14, 1.23, 0.04],
    [0.062, 1.262, 0.03], [0.055, 1.288, 0.01], [0, 1.29],
  ])
  const s = new THREE.Shape(), w = 0.026, tip = 0.05, arm = 0.092
  s.moveTo(-tip, -0.105); s.lineTo(tip, -0.105); s.quadraticCurveTo(w, -0.05, w, -w)
  s.quadraticCurveTo(0.05, -w, arm, -tip); s.lineTo(arm, tip); s.quadraticCurveTo(0.05, w, w, w)
  s.quadraticCurveTo(w, 0.05, tip, arm); s.lineTo(-tip, arm); s.quadraticCurveTo(-w, 0.05, -w, w)
  s.quadraticCurveTo(-0.05, w, -arm, tip); s.lineTo(-arm, -tip); s.quadraticCurveTo(-0.05, -w, -w, -w)
  s.quadraticCurveTo(-w, -0.05, -tip, -0.105)
  const cross = extruded(s, 0.07, 0.012, 6)
  cross.scale(1.3, 1.3, 1.3)
  cross.translate(0, 1.42, 0)
  return { radius: R, body: join([cup, flat(cross, 1.27)]) }
}

/** Parte la malla en trozos por cercanía a semillas repartidas por la altura. */
function shatter(geometry: THREE.BufferGeometry, height: number, radius: number) {
  const pos = geometry.getAttribute('position'), nor = geometry.getAttribute('normal'), col = geometry.getAttribute('color')
  const index = geometry.index!
  const seeds = Array.from({ length: 20 }, (_, i) => {
    const a = i * 2.4, r = radius * 0.6
    return new THREE.Vector3(Math.cos(a) * r, ((i + 0.5) / 20) * height, Math.sin(a) * r)
  })
  const cells: number[][] = seeds.map(() => [])
  const c = new THREE.Vector3()
  for (let t = 0; t < index.count; t += 3) {
    const tri = [index.getX(t), index.getX(t + 1), index.getX(t + 2)]
    c.set(0, 0, 0)
    for (const v of tri) { c.x += pos.getX(v) / 3; c.y += pos.getY(v) / 3; c.z += pos.getZ(v) / 3 }
    let best = 0, bestD = Infinity
    seeds.forEach((s, i) => { const d = s.distanceToSquared(c); if (d < bestD) { bestD = d; best = i } })
    cells[best]!.push(tri[0]!, tri[1]!, tri[2]!)
  }
  return cells.filter((cell) => cell.length > 0).map((cell) => {
    const center = new THREE.Vector3()
    for (const v of cell) { center.x += pos.getX(v); center.y += pos.getY(v); center.z += pos.getZ(v) }
    center.divideScalar(cell.length)
    const p = new Float32Array(cell.length * 3), n = new Float32Array(cell.length * 3), k = new Float32Array(cell.length * 3)
    cell.forEach((v, i) => {
      p.set([pos.getX(v) - center.x, pos.getY(v) - center.y, pos.getZ(v) - center.z], i * 3)
      n.set([nor.getX(v), nor.getY(v), nor.getZ(v)], i * 3)
      k.set([col.getX(v), col.getY(v), col.getZ(v)], i * 3)
    })
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(p, 3))
    g.setAttribute('normal', new THREE.BufferAttribute(n, 3))
    g.setAttribute('color', new THREE.BufferAttribute(k, 3))
    return { geometry: g, center }
  })
}

export function createModels(): Record<PieceType, PieceModel> {
  const build = (type: PieceType): PieceModel => {
    const { body, radius } = shape(type)
    body.computeBoundingBox()
    const height = body.boundingBox!.max.y
    return { body, band: band(radius), chunks: shatter(body, height, radius), height, radius }
  }
  return { p: build('p'), n: build('n'), b: build('b'), r: build('r'), q: build('q'), k: build('k') }
}

export function disposeModels(models: Record<PieceType, PieceModel>) {
  for (const m of Object.values(models)) {
    m.body.dispose(); m.band.dispose()
    for (const c of m.chunks) c.geometry.dispose()
  }
}
