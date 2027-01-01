import type { LoggedEvent, PlayerInfo } from '../shared/types.ts'

export function summarize(events: LoggedEvent[]) {
  const first = events[0], end = events.at(-1)
  if (first?.type !== 'start' || end?.type !== 'end' || end.reason === 'stopped') throw Error('Partida sin resultado')
  const name = (player: PlayerInfo) => [player.modelLabel, player.effort].filter(Boolean).join(' · ')
  const moves = events.filter(e => e.type === 'move')
  return {
    w: name(first.white), b: name(first.black), winner: end.winner, reason: end.reason,
    moves: Math.ceil(moves.length / 2), practice: first.white.company === 'Stockfish' && first.black.company === 'Stockfish',
  }
}

export function standings(games: ReturnType<typeof summarize>[]) {
  const scores = new Map<string, { name: string; played: number; wins: number; draws: number; points: number }>()
  for (const game of games) {
    for (const color of ['w', 'b'] as const) {
      const name = game[color]
      const row = scores.get(name) ?? { name, played: 0, wins: 0, draws: 0, points: 0 }
      row.played++
      if (game.winner === color) row.wins++
      if (game.winner === null) row.draws++
      row.points = row.wins + row.draws / 2
      scores.set(name, row)
    }
  }
  return [...scores.values()].sort((a,b) => b.points - a.points || b.wins - a.wins || a.name.localeCompare(b.name))
}
