const EFFORTS: Record<string, string> = { low: 'Bajo', medium: 'Medio', high: 'Alto', xhigh: 'Muy alto', max: 'Máximo' }
export const effortLabel = (effort: string): string => EFFORTS[effort] ?? effort
