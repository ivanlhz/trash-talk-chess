// Historial de partidas acabadas y su resumen por rival y por pareja.
import { relativeElo, type Elo } from './elo.ts'
import type { PlayerStats } from './stats.ts'
import { totalTokens } from './stats.ts'
import type { Billing, Color, EndReason, PlayerInfo } from './types.ts'

export interface RecordedPlayer extends PlayerInfo { stats: PlayerStats }
export interface GameRecord {
  id: string
  /** Fecha ISO del final. */
  date: string
  white: RecordedPlayer
  black: RecordedPlayer
  winner: Color | null
  reason: EndReason
  san: string[]
}

/** Mismo modelo y mismo esfuerzo es el mismo rival, aunque cambie la conexión. */
export const rivalKey = (p: { model: string; effort: string }): string => `${p.model.split('/').pop()}|${p.effort}`

export interface Rival { key: string; label: string; company: string; accent: string; effort: string; billing: Billing }
export interface Totals {
  games: number; wins: number; draws: number; losses: number
  accuracy: number | null
  msPerMove: number | null
  illegal: number
  tokensPerGame: number | null
  costPerGame: number | null
  /** Suma de todas las partidas con coste conocido, y cuántas no lo tienen. */
  cost: number | null; unpriced: number
  tokens: number | null; uncounted: number
}
export interface Duel {
  a: Rival; b: Rival
  games: number; winsA: number; draws: number; winsB: number
  /** Partidas en las que `a` llevó blancas. */
  whiteA: number
  /** Tanto por ciento de los puntos que se lleva `a`, y entre qué valores estaría con más partidas (95 %). */
  score: number; low: number; high: number
  totalsA: Totals; totalsB: Totals
  reasons: Partial<Record<EndReason, number>>
  last: string
}
/** Partida suelta para la lista: sin estadísticas y con lo justo para su PGN. */
export interface PlayedGame extends Omit<GameRecord, 'white' | 'black'> {
  white: PlayerInfo; black: PlayerInfo; replay: boolean
  /** Dólares de cada jugador; null si no se conoce. */
  cost: Record<Color, number | null>
}
export interface History { games: number; rivals: (Rival & Totals & { elo: Elo | null })[]; duels: Duel[] }

const sum = (values: (number | null)[]): number | null => {
  const known = values.filter((v) => v !== null)
  return known.length ? known.reduce((a, b) => a + b, 0) : null
}
const unknown = (values: (number | null)[]): number => values.filter((v) => v === null).length
const mean = (values: (number | null)[]): number | null => {
  const known = values.filter((v) => v !== null)
  return known.length ? known.reduce((a, b) => a + b, 0) / known.length : null
}

/** Intervalo de Wilson: con pocas partidas sale ancho, que es lo honesto. */
export function margin(points: number, games: number): { low: number; high: number } {
  if (!games) return { low: 0, high: 100 }
  const z = 1.96
  const p = points / games
  const middle = p + z * z / (2 * games)
  const spread = z * Math.sqrt(p * (1 - p) / games + z * z / (4 * games * games))
  const scale = 100 / (1 + z * z / games)
  return { low: Math.max(0, (middle - spread) * scale), high: Math.min(100, (middle + spread) * scale) }
}

interface Entry { player: RecordedPlayer; result: 'win' | 'draw' | 'loss' }

function totals(entries: Entry[]): Totals {
  const stats = entries.map((e) => e.player.stats)
  const moves = stats.reduce((n, s) => n + s.moves, 0)
  const costs = stats.map((s) => s.usage?.cost ?? null)
  const tokens = stats.map((s) => (s.usage ? totalTokens(s.usage) : null))
  return {
    games: entries.length,
    wins: entries.filter((e) => e.result === 'win').length,
    draws: entries.filter((e) => e.result === 'draw').length,
    losses: entries.filter((e) => e.result === 'loss').length,
    accuracy: mean(stats.map((s) => s.accuracy)),
    msPerMove: moves ? stats.reduce((n, s) => n + s.ms, 0) / moves : null,
    illegal: stats.reduce((n, s) => n + s.illegal, 0),
    tokensPerGame: mean(tokens),
    costPerGame: mean(costs),
    cost: sum(costs), unpriced: unknown(costs),
    tokens: sum(tokens), uncounted: unknown(tokens),
  }
}

const describe = (p: PlayerInfo): Rival => ({ key: rivalKey(p), label: p.modelLabel, company: p.company, accent: p.accent, effort: p.effort, billing: p.billing })

/** Los registros van de más antiguo a más reciente. */
export function summarise(records: GameRecord[]): History {
  const rivals = new Map<string, { rival: Rival; entries: Entry[] }>()
  const duels = new Map<string, { a: Rival; b: Rival; games: { a: Entry; b: Entry; record: GameRecord }[] }>()
  for (const record of records) {
    const entry = (color: Color): Entry => ({
      player: color === 'w' ? record.white : record.black,
      result: record.winner === null ? 'draw' : record.winner === color ? 'win' : 'loss',
    })
    const pair = [entry('w'), entry('b')] as [Entry, Entry]
    for (const e of pair) {
      const rival = describe(e.player)
      const known = rivals.get(rival.key)
      rivals.set(rival.key, { rival, entries: [...(known?.entries ?? []), e] })
    }
    const [a, b] = rivalKey(pair[0].player) <= rivalKey(pair[1].player) ? pair : [pair[1], pair[0]] as [Entry, Entry]
    const id = `${rivalKey(a.player)} ${rivalKey(b.player)}`
    duels.set(id, { a: describe(a.player), b: describe(b.player), games: [...(duels.get(id)?.games ?? []), { a, b, record }] })
  }
  const elo = relativeElo([...duels.values()].map(({ a, b, games }) => ({
    a: a.key, b: b.key, games: games.length, points: games.reduce((n, g) => n + (g.a.result === 'win' ? 1 : g.a.result === 'draw' ? 0.5 : 0), 0),
  })))
  return {
    games: records.length,
    rivals: [...rivals.values()].map(({ rival, entries }) => ({ ...rival, ...totals(entries), elo: elo.get(rival.key) ?? null })).sort((x, y) => y.games - x.games),
    duels: [...duels.values()].map(({ a, b, games }): Duel => {
      const [totalsA, totalsB] = [totals(games.map((g) => g.a)), totals(games.map((g) => g.b))]
      const points = totalsA.wins + totalsA.draws / 2
      const reasons: Duel['reasons'] = {}
      for (const { record } of games) reasons[record.reason] = (reasons[record.reason] ?? 0) + 1
      return {
        a, b, games: games.length, winsA: totalsA.wins, draws: totalsA.draws, winsB: totalsB.wins,
        whiteA: games.filter((g) => g.a.player === g.record.white).length,
        score: points / games.length * 100, ...margin(points, games.length), totalsA, totalsB, reasons, last: games.at(-1)!.record.date,
      }
    }).sort((x, y) => y.last.localeCompare(x.last)),
  }
}
