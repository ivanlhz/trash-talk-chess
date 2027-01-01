import { tr } from './locale.ts'
import { h } from './dom.ts'
import { effortLabel } from './labels.ts'

export const LEVELS = ['low', 'medium', 'high', 'xhigh', 'max']

/** Medidor de potencia: de una a cinco barras según el esfuerzo. null si el modelo no lo tiene. */
export function effortIcon(effort: string): HTMLElement | null {
  const level = LEVELS.indexOf(effort) + 1
  if (!level) return null
  const label = tr(`Esfuerzo ${effortLabel(effort).toLowerCase()}`, `Effort ${effortLabel(effort).toLowerCase()}`)
  return h('span', { class: 'power', role: 'img', 'aria-label': label, title: label }, ...LEVELS.map((_, i) => h('i', { 'data-on': i < level })))
}
