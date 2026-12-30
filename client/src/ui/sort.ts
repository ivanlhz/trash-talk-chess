export type Direction = 'ascending' | 'descending'
type Value = number | string | null

/** Ordena una copia. Lo que no tiene dato va siempre al final, se mire como se mire. */
export function sorted<T>(rows: T[], value: (row: T) => Value, direction: Direction): T[] {
  const sign = direction === 'ascending' ? 1 : -1
  return [...rows].sort((a, b) => {
    const [x, y] = [value(a), value(b)]
    if (x === null || y === null) return Number(x === null) - Number(y === null)
    return sign * (typeof x === 'string' ? x.localeCompare(String(y), 'es', { numeric: true }) : x - Number(y))
  })
}
