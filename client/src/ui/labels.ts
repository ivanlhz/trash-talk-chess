import { tr } from './locale.ts'
const EFFORTS: Record<string, string> = { low: tr('Bajo', 'Low'), medium: tr('Medio', 'Medium'), high: tr('Alto', 'High'), xhigh: tr('Muy alto', 'Very high'), max: tr('Máximo', 'Max') }
export const effortLabel = (effort: string): string => EFFORTS[effort] ?? effort
