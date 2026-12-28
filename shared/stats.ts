// Estadísticas de una partida, sacadas de su registro. Las usan la pantalla y el historial.
import type { Color, GameEvent, Quality, Usage } from './types.ts'

export interface PlayerStats {
  moves: number
  /** Tiempo pensando, sin pausas, con el turno perdido por tiempo incluido. */
  ms: number
  maxMs: number
  /** Media de la precisión de cada jugada; null sin análisis. */
  accuracy: number | null
  quality: Record<Quality, number>
  illegal: number
  /** null si la conexión no informa de su consumo. */
  usage: Usage | null
}

interface Tally extends PlayerStats { rated: number; sum: number }
export type MatchTally = Record<Color, Tally> & { movers: Color[]; limit: number }

const blank = (): Tally => ({
  moves: 0, ms: 0, maxMs: 0, accuracy: null, illegal: 0, usage: null, rated: 0, sum: 0,
  quality: { brilliant: 0, best: 0, good: 0, inaccuracy: 0, mistake: 0, blunder: 0 },
})
export const newTally = (): MatchTally => ({ w: blank(), b: blank(), movers: [], limit: 0 })

/** Suma un suceso. Sirve igual en directo que al releer el registro. */
export function count(tally: MatchTally, event: GameEvent): void {
  switch (event.type) {
    case 'start': tally.limit = event.config.moveSeconds * 1000; break
    case 'move': {
      const side = tally[event.color]
      tally.movers[event.ply] = event.color
      side.moves++
      side.ms += event.ms
      side.maxMs = Math.max(side.maxMs, event.ms)
      break
    }
    case 'eval': {
      const color = tally.movers[event.ply]
      if (!color) break
      const side = tally[color]
      if (event.quality) side.quality[event.quality]++
      if (event.accuracy !== null) side.accuracy = (side.sum += event.accuracy) / ++side.rated
      break
    }
    case 'illegal': tally[event.color].illegal++; break
    case 'usage': tally[event.color].usage = event.usage; break
    case 'end':
      if (event.reason === 'time' && event.winner) {
        const side = tally[event.winner === 'w' ? 'b' : 'w']
        side.ms += tally.limit
        side.maxMs = Math.max(side.maxMs, tally.limit)
      }
      break
  }
}

export function playerStats({ rated: _rated, sum: _sum, ...stats }: Tally): PlayerStats { return stats }

export const totalTokens = (u: Usage): number => u.input + u.cacheRead + u.cacheWrite + u.output
