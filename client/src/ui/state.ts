import { count, newTally, type MatchTally } from '../../../shared/stats.ts'
import type { Color, GameEvent, LoggedEvent, MatchConfig, MoveEvent, PlayerInfo, Quality } from '../../../shared/types.ts'

export interface Played { move: MoveEvent; quality: Quality | null; best: string | null }
/** Una réplica de blancas y su respuesta: así se lee el pique de izquierda a derecha. */
export interface Exchange { number: number; w: string[]; b: string[] }

export interface MatchState {
  players: Record<Color, PlayerInfo>
  config: MatchConfig
  fen: string
  last: MoveEvent | null
  moves: Played[]
  exchanges: Exchange[]
  think: Record<Color, string>
  plan: Record<Color, MoveEvent | null>
  taken: Record<Color, string[]>
  win: number
  mate: number | null
  active: Color | null
  turnAt: number
  spent: Record<Color, number | null>
  waiting: Record<Color, boolean>
  illegal: { color: Color; attempt: string; count: number; max: number } | null
  paused: { color: Color; message: string; at: number } | null
  end: Extract<GameEvent, { type: 'end' }> | null
  tally: MatchTally
}

const MAX_THINK = 12_000

export function begin(event: Extract<GameEvent, { type: 'start' }>): MatchState {
  const tally = newTally()
  count(tally, event)
  return {
    tally,
    players: { w: event.white, b: event.black }, config: event.config, fen: event.fen, last: null, moves: [], exchanges: [],
    think: { w: '', b: '' }, plan: { w: null, b: null }, taken: { w: [], b: [] }, win: 50, mate: null, active: null, turnAt: 0,
    spent: { w: null, b: null }, waiting: { w: false, b: false }, illegal: null, paused: null, end: null,
  }
}

function speak(state: MatchState, color: Color, text: string): void {
  if (!text) return
  let last = state.exchanges.at(-1)
  if (!last || (color === 'w' && last.b.length)) {
    last = { number: Math.floor((state.last?.ply ?? 0) / 2) + 1, w: [], b: [] }
    state.exchanges.push(last)
  }
  last[color].push(text)
}

/** Aplica un suceso al estado. No toca la pantalla: sirve igual en directo y al reconectar. */
export function reduce(state: MatchState, event: LoggedEvent): void {
  count(state.tally, event)
  switch (event.type) {
    case 'waiting': state.waiting[event.color] = !event.connected; break
    case 'turn':
      state.active = event.color
      state.turnAt = event.t
      state.think[event.color] = ''
      state.illegal = null
      break
    case 'think': state.think[event.color] = (state.think[event.color] + event.text).slice(-MAX_THINK); break
    case 'move':
      state.fen = event.fen
      state.last = event
      state.moves.push({ move: event, quality: null, best: null })
      state.plan[event.color] = event
      state.spent[event.color] = event.ms
      if (event.captured) state.taken[event.color].push(event.captured)
      state.active = null
      state.illegal = null
      speak(state, event.color, event.say)
      break
    case 'eval': {
      const played = state.moves.find((m) => m.move.ply === event.ply)
      if (played) { played.quality = event.quality; played.best = event.best }
      state.win = event.win
      state.mate = event.mate
      break
    }
    case 'chat': speak(state, event.color, event.text); break
    case 'illegal': state.illegal = event; break
    case 'paused': state.paused = { color: event.color, message: event.message, at: event.t }; break
    case 'resumed':
      // El árbitro no cuenta la pausa en el tiempo de la jugada.
      if (state.paused) state.turnAt += event.t - state.paused.at
      state.paused = null
      break
    case 'end':
      state.end = event
      state.active = null
      state.paused = null
      state.illegal = null
      state.waiting = { w: false, b: false }
      break
  }
}

const VALUE: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9 }

/** Ventaja de material de las blancas, contada sobre el tablero (incluye coronaciones). */
export function material(fen: string): number {
  let sum = 0
  for (const letter of fen.split(' ')[0]!) {
    const value = VALUE[letter.toLowerCase()] ?? 0
    sum += letter === letter.toLowerCase() ? -value : value
  }
  return sum
}

export const byValue = (pieces: string[]): string[] => [...pieces].sort((a, b) => VALUE[b]! - VALUE[a]!)
