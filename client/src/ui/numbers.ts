import { tr } from './locale.ts'
import type { Billing } from '../../../shared/types.ts'

export const NONE = '–'
const compact = new Intl.NumberFormat(tr('es', 'en'), { notation: 'compact', maximumFractionDigits: 1 })
const decimal = new Intl.NumberFormat(tr('es', 'en'), { maximumFractionDigits: 1 })
const cents = new Intl.NumberFormat(tr('es', 'en'), { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const tiny = new Intl.NumberFormat(tr('es', 'en'), { maximumSignificantDigits: 2 })

export const amount = (n: number | null): string => (n === null ? NONE : compact.format(n))
export const percent = (n: number | null): string => (n === null ? NONE : `${decimal.format(n)} %`)
export const dollars = (n: number | null): string => (n === null ? NONE : n === 0 ? '0 $' : `${(n < 0.1 ? tiny : cents).format(n)} $`)
/** Coste conjunto. Si falta el de alguien, lo conocido es solo un mínimo. */
export function jointCost(costs: (number | null)[]): string {
  const known = costs.filter((c) => c !== null)
  return atLeast(known.length ? known.reduce((a, b) => a + b, 0) : null, costs.length - known.length, dollars)
}
/** Suma a la que le faltan `missing` datos: sin ninguno no se inventa un cero. */
export const atLeast = (sum: number | null, missing: number, format: (n: number) => string): string =>
  sum === null ? tr('Sin datos', 'Unknown') : missing ? tr(`Al menos ${format(sum)}`, `At least ${format(sum)}`) : format(sum)
export function duration(ms: number | null): string {
  if (ms === null) return NONE
  const seconds = ms / 1000
  if (seconds < 60) return `${decimal.format(seconds)} s`
  const whole = Math.round(seconds)
  return `${Math.floor(whole / 60)} min ${whole % 60} s`
}

/** Qué significa el coste de cada rival: nunca se da por cobrado lo que cubre una suscripción. */
export function costNote(name: string, billing: Billing): string {
  switch (billing) {
    case 'subscription': return tr(`${name} juega con tu suscripción: el coste es lo que valdría por API, no un cargo.`, `${name} uses your subscription. The estimate shows equivalent API costs.`)
    case 'api': return tr(`${name} se paga por uso: el coste es una estimación con la tarifa pública.`, `${name} is billed by usage. The estimate uses public rates.`)
    case 'local': return tr(`${name} corre en tu equipo: no cuesta dinero.`, `${name} runs locally for free.`)
    case 'unknown': return tr(`${name} se conecta por su cuenta y no dice lo que gasta.`, `${name} connects independently and does not report costs.`)
  }
}
