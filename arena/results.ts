import type { GameRecord } from '../shared/history.ts'
import type { Color, EndReason, LoggedEvent, PlayerInfo } from '../shared/types.ts'

export type Result = { id: string; w: string; b: string; moves: number; winner: Color | null; reason: EndReason }
const name = (player: PlayerInfo) => [player.modelLabel, player.effort].filter(Boolean).join(' · ')
export function resultOf(record: GameRecord): Result {
  return { id: record.id, w: name(record.white), b: name(record.black), winner: record.winner,
    reason: record.reason, moves: Math.ceil(record.san.length / 2) }
}

export function summarize(events: LoggedEvent[]) {
  const first = events[0], end = events.at(-1)
  if (first?.type !== 'start' || end?.type !== 'end' || end.reason === 'stopped') throw Error('Partida sin resultado')
  const moves = events.filter(e => e.type === 'move')
  return {
    w: name(first.white), b: name(first.black), winner: end.winner, reason: end.reason,
    moves: Math.ceil(moves.length / 2), practice: [first.white, first.black].some(p => p.company === 'Stockfish' || p.provider === 'sparring'),
    movesOnly: !events.some(e => e.type === 'eval' || e.type === 'chat' || (e.type === 'move' && (e.ms || e.say))),
  }
}

export function standings(games: Pick<Result, 'w' | 'b' | 'winner'>[]) {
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

export const model = (label: string) => label.split(' · ')[0]!
export function accepts(game: Pick<Result, 'w' | 'b' | 'winner'>, query: string, player: string, effort: string, outcome: string) {
  const text = (game.w + ' ' + game.b).toLowerCase()
  return (!outcome || (game.winner ?? 'draw') === outcome) &&
    query.trim().toLowerCase().split(/\s+/).every(word => text.includes(word)) &&
    [game.w, game.b].some(label => (!player || model(label) === player) && (!effort || label.endsWith(' · ' + effort)))
}

export function duels<T extends Pick<Result,'w'|'b'>>(games:T[]) {
  const groups = new Map<string,T[]>()
  for (const g of games) {
    const key = JSON.stringify([g.w,g.b].sort())
    const group = groups.get(key) ?? []
    group.push(g)
    groups.set(key,group)
  }
  return [...groups.values()]
}
