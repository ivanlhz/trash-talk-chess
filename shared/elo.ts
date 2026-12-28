// ELO relativo: cuánto mejor es un modelo que otro dentro de los que se han enfrentado aquí.
// Modelo de Bradley-Terry (aproximación variacional normal) sobre todas las partidas a la vez, así que no depende del orden en que se jugaron.

export interface Pairing { a: string; b: string; games: number; /** Puntos de `a`; las tablas valen medio. */ points: number }
export interface Elo {
  /** 1500 es la media de su grupo. */
  rating: number
  /** Margen del 95 %. */
  margin: number
  games: number
  /** Desde 1. Solo se pueden comparar modelos del mismo grupo: los unidos por rivales comunes. */
  group: number
  /** Lo ha ganado o perdido todo: el número depende de la prudencia del cálculo, no solo de las partidas. */
  sweep: boolean
}

export const ELO_MIN_GAMES = 5
const CENTRE = 1500
const SCALE = 400 / Math.LN10
/** Diferencias habituales entre modelos antes de ver ninguna partida. Evita un ELO infinito tras un 6-0. */
const SPREAD = 400 / SCALE

/** Una normal repartida en 33 puntos, de -4 a 4 desviaciones: posición y peso. */
const NODES = ((): [number, number][] => {
  const points = Array.from({ length: 33 }, (_, i) => (i - 16) / 4)
  const total = points.reduce((n, p) => n + Math.exp(-p * p / 2), 0)
  return points.map((p) => [p, Math.exp(-p * p / 2) / total])
})()

function invert(matrix: number[][]): number[][] {
  const n = matrix.length
  const m = matrix.map((row, i) => [...row, ...row.map((_, j) => (i === j ? 1 : 0))])
  // Simétrica y definida positiva: no hace falta buscar pivote.
  for (let i = 0; i < n; i++) {
    const pivot = m[i]![i]!
    m[i] = m[i]!.map((v) => v / pivot)
    for (let k = 0; k < n; k++) {
      const factor = m[k]![i]!
      if (k !== i && factor) m[k] = m[k]!.map((v, j) => v - factor * m[i]![j]!)
    }
  }
  return m.map((row) => row.slice(n))
}

function fit(size: number, pairs: { a: number; b: number; games: number; points: number }[]): { value: number; deviation: number }[] {
  const x = Array<number>(size).fill(0)
  /** Inversa de la covarianza. Se actualiza a medias para que no oscile. */
  let known = x.map((_, i) => x.map((_, j) => (i === j ? 1 / SPREAD ** 2 : 0)))
  let covariance = x.map((_, i) => x.map((_, j) => (i === j ? SPREAD ** 2 : 0)))
  for (let round = 0; round < 300; round++) {
    const slope = x.map((v) => -v / SPREAD ** 2)
    const curve = x.map((_, i) => x.map((_, j) => (i === j ? 1 / SPREAD ** 2 : 0)))
    for (const { a, b, games, points } of pairs) {
      // Se promedia sobre lo que aún no se sabe: medir solo en el punto central da márgenes demasiado estrechos.
      const doubt = Math.sqrt(covariance[a]![a]! + covariance[b]![b]! - 2 * covariance[a]![b]!)
      let gap = points
      let weight = 0
      for (const [node, share] of NODES) {
        const expected = 1 / (1 + Math.exp(x[b]! - x[a]! - node * doubt))
        gap -= games * share * expected
        weight += games * share * expected * (1 - expected)
      }
      slope[a]! += gap; slope[b]! -= gap
      curve[a]![a]! += weight; curve[b]![b]! += weight
      curve[a]![b]! -= weight; curve[b]![a]! -= weight
    }
    const change = Math.max(...curve.flatMap((row, i) => row.map((v, j) => Math.abs(v - known[i]![j]!) / (1 + Math.abs(v)))))
    known = curve.map((row, i) => row.map((v, j) => (v + known[i]![j]!) / 2))
    covariance = invert(known)
    const step = covariance.map((row) => row.reduce((n, v, j) => n + v * slope[j]!, 0))
    const largest = Math.max(...step.map(Math.abs))
    if (largest < 1e-9 && change < 1e-9) break
    step.forEach((v, i) => { x[i]! += v / Math.max(1, largest) })
  }
  // El margen es respecto a la media del grupo, que es lo único que miden las partidas.
  const rows = covariance.map((row) => row.reduce((n, v) => n + v, 0) / size)
  const whole = rows.reduce((n, v) => n + v, 0) / size
  return x.map((value, i) => ({ value, deviation: Math.sqrt(Math.max(0, covariance[i]![i]! - 2 * rows[i]! + whole)) }))
}

/** Quien solo ha jugado contra sí mismo no aparece: esas partidas no comparan nada. */
export function relativeElo(pairings: Pairing[]): Map<string, Elo> {
  const useful = pairings.filter((p) => p.a !== p.b && p.games > 0)
  const groups: Set<string>[] = []
  for (const { a, b } of useful) {
    const touched = groups.filter((g) => g.has(a) || g.has(b))
    for (const g of touched) groups.splice(groups.indexOf(g), 1)
    groups.push(new Set([...touched.flatMap((g) => [...g]), a, b]))
  }
  const result = new Map<string, Elo>()
  groups.forEach((group, number) => {
    const keys = [...group]
    const pairs = useful.filter((p) => group.has(p.a))
    fit(keys.length, pairs.map((p) => ({ ...p, a: keys.indexOf(p.a), b: keys.indexOf(p.b) }))).forEach(({ value, deviation }, i) => {
      const key = keys[i]!
      const own = pairs.filter((p) => p.a === key || p.b === key)
      const games = own.reduce((n, p) => n + p.games, 0)
      const points = own.reduce((n, p) => n + (p.a === key ? p.points : p.games - p.points), 0)
      result.set(key, { rating: CENTRE + value * SCALE, margin: 1.96 * deviation * SCALE, games, group: number + 1, sweep: points === 0 || points === games })
    })
  })
  return result
}
