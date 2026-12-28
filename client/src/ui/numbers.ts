import type { Billing } from '../../../shared/types.ts'

export const NONE = '–'
const compact = new Intl.NumberFormat('es', { notation: 'compact', maximumFractionDigits: 1 })
const decimal = new Intl.NumberFormat('es', { maximumFractionDigits: 1 })
const cents = new Intl.NumberFormat('es', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const tiny = new Intl.NumberFormat('es', { maximumSignificantDigits: 2 })

export const amount = (n: number | null): string => (n === null ? NONE : compact.format(n))
export const percent = (n: number | null): string => (n === null ? NONE : `${decimal.format(n)} %`)
export const dollars = (n: number | null): string => (n === null ? NONE : n === 0 ? '0 $' : `${(n < 0.1 ? tiny : cents).format(n)} $`)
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
    case 'subscription': return `${name} juega con tu suscripción: el coste es lo que valdría por API, no un cargo.`
    case 'api': return `${name} se paga por uso: el coste es una estimación con la tarifa pública.`
    case 'local': return `${name} corre en tu equipo: no cuesta dinero.`
    case 'unknown': return `${name} se conecta por su cuenta y no dice lo que gasta.`
  }
}
