// Exporta una partida a PGN, el formato que leen Lichess, Chess.com y cualquier programa de ajedrez.
import type { GameEvent, PlayerInfo, Color, EndReason, Quality } from './types.ts'

export interface PgnMove { san: string; ms?: number; say?: string; cp?: number; mate?: number | null; quality?: Quality | null }
export interface PgnGame { id: string; white: PlayerInfo; black: PlayerInfo; winner: Color | null; reason: EndReason | null; moves: PgnMove[] }

const NAG: Partial<Record<Quality, string>> = { brilliant: '$3', inaccuracy: '$6', mistake: '$2', blunder: '$4' }
const TERMINATION: Partial<Record<EndReason, string>> = { time: 'time forfeit', illegal: 'rules infraction', silence: 'abandoned', judges: 'adjudication', stopped: 'unterminated' }

/** El estándar permite escapar las comillas, pero hay lectores que no lo entienden. */
const quoted = (text: string) => text.replace(/[\r\n]+/g, ' ').replace(/\\/g, '/').replace(/"/g, "'")
/** Dentro de un comentario, «}» lo cerraría y «[%» parecería una orden. */
const comment = (text: string) => text.replace(/[\r\n]+/g, ' ').replace(/[{}]/g, '').replace(/\[%/g, '[')

function clock(ms: number): string {
  const s = Math.round(ms / 1000)
  return `${Math.floor(s / 3600)}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
}

/** Reúne lo que necesita el PGN a partir del registro de una partida. */
export function pgnGame(events: GameEvent[]): PgnGame | null {
  const start = events.find((e) => e.type === 'start')
  if (!start) return null
  const end = events.find((e) => e.type === 'end')
  const evals = new Map(events.flatMap((e) => (e.type === 'eval' ? [[e.ply, e] as const] : [])))
  return {
    id: start.id, white: start.white, black: start.black, winner: end?.winner ?? null, reason: end?.reason ?? null,
    moves: events.flatMap((e) => {
      if (e.type !== 'move') return []
      const score = evals.get(e.ply)
      return [{ san: e.san, ms: e.ms, say: e.say, cp: score?.cp, mate: score?.mate, quality: score?.quality }]
    }),
  }
}

export function toPgn(game: PgnGame): string {
  const { id, white, black, winner, reason, moves } = game
  const result = reason === null || reason === 'stopped' ? '*' : winner === null ? '1/2-1/2' : winner === 'w' ? '1-0' : '0-1'
  const name = (p: PlayerInfo) => (p.effort ? `${p.modelLabel} (${p.effort})` : p.modelLabel)
  const [, y, m, d, hh, mm, ss] = /^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)/.exec(id) ?? []
  const date = y ? `${y}.${m}.${d}` : '????.??.??'
  const tags: [string, string][] = [
    ['Event', 'Trash Talk Chess'], ['Site', 'https://github.com/ivanlhz/trash-talk-chess'], ['Date', date], ['Round', '-'],
    ['White', name(white)], ['Black', name(black)], ['Result', result],
    ...(y ? [['UTCDate', date], ['UTCTime', `${hh}:${mm}:${ss}`]] as [string, string][] : []),
    ['WhiteTeam', white.company], ['BlackTeam', black.company], ['WhiteType', 'program'], ['BlackType', 'program'],
    ['Termination', reason === null ? 'unterminated' : TERMINATION[reason] ?? 'normal'],
  ]
  let interrupted = true
  const body = moves.map((move, i) => {
    const number = i % 2 === 0 ? `${i / 2 + 1}. ` : interrupted ? `${(i + 1) / 2}... ` : ''
    // Un mate ya dado (0) no tiene notación de evaluación.
    const score = move.mate ? `[%eval #${move.mate}]` : move.cp !== undefined && move.mate == null ? `[%eval ${(move.cp / 100).toFixed(2)}]` : ''
    const notes = [score, move.ms === undefined ? '' : `[%emt ${clock(move.ms)}]`, comment(move.say ?? '')].filter(Boolean).join(' ')
    interrupted = notes !== ''
    return [number + move.san, move.quality && NAG[move.quality], notes && `{ ${notes} }`].filter(Boolean).join(' ')
  })
  return `${tags.map(([key, value]) => `[${key} "${quoted(value)}"]`).join('\n')}\n\n${[...body, result].join('\n')}\n`
}

export const pgnName = ({ id, white, black }: Pick<PgnGame, 'id' | 'white' | 'black'>): string =>
  `${[id.slice(0, 8), white.modelLabel, 'vs', black.modelLabel].join('-').replace(/[^\w.-]+/g, '-')}.pgn`
