import type { Color } from '../../../shared/types.ts'

export const INK = '#14110f'
export const BONE = '#f6efe2'

type Rgb = [number, number, number]

const parse = (hex: string): Rgb => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb
const format = (rgb: Rgb): string => `#${rgb.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`
const linear = (rgb: Rgb): Rgb => rgb.map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4)) as Rgb

/** Mezcla `amount` (0-1) del segundo color en el primero. */
export function mix(a: string, b: string, amount: number): string {
  const [x, y] = [parse(a), parse(b)]
  return format(x.map((v, i) => v + (y[i]! - v) * amount) as Rgb)
}

export function contrast(a: string, b: string): number {
  const [x, y] = [a, b].map((hex) => { const [r, g, bl] = linear(parse(hex)); return 0.2126 * r + 0.7152 * g + 0.0722 * bl }) as [number, number]
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
}

/** Distancia perceptual (OKLab). Por debajo de 0,2 dos territorios se confunden. */
export function distance(a: string, b: string): number {
  const lab = (hex: string): Rgb => {
    const [r, g, bl] = linear(parse(hex))
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * bl)
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * bl)
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * bl)
    return [
      0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
      1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
      0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
    ]
  }
  const [x, y] = [lab(a), lab(b)]
  return Math.hypot(...x.map((v, i) => v - y[i]!))
}

/** La frontera pasa por debajo de los textos: ambos colores deben admitir tinta encima. */
export function forInk(accent: string): string {
  let color = /^#[0-9a-f]{6}$/i.test(accent) ? accent.toLowerCase() : '#d9dde3'
  while (contrast(color, INK) < 6) color = mix(color, '#ffffff', 0.08)
  return color
}

const RESERVES = ['#5b93ff', '#f2c14b', '#e07a52', '#2fc39a']

export function resolveAccents(white: string, black: string): Record<Color, string> {
  const w = forInk(white)
  const b = forInk(black)
  if (distance(w, b) >= 0.13) return { w, b }
  return { w, b: RESERVES.reduce((best, c) => (distance(w, c) > distance(w, best) ? c : best)) }
}
