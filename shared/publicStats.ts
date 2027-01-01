import type { GameRecord, RecordedPlayer } from './history.ts'
import type { PlayerStats } from './stats.ts'
import type { Billing, Color } from './types.ts'

export type PublicStats = Record<Color, PlayerStats & { billing: Billing }>

// Solo datos del marcador. No copiar configuraciones, eventos ni textos de los agentes.
function side({ billing, stats }: RecordedPlayer): PublicStats[Color] {
  const { moves, ms, maxMs, accuracy, illegal, usage, quality } = stats
  const { brilliant, best, good, inaccuracy, mistake, blunder } = quality
  return {
    billing, moves, ms, maxMs, accuracy, illegal,
    quality: { brilliant, best, good, inaccuracy, mistake, blunder },
    usage: usage && {
      input: usage.input, output: usage.output, reasoning: usage.reasoning,
      cacheRead: usage.cacheRead, cacheWrite: usage.cacheWrite, cost: usage.cost,
    },
  }
}

export function publicStats(record: GameRecord): PublicStats {
  return { w: side(record.white), b: side(record.black) }
}
