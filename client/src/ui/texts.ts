import { tr } from './locale.ts'
import { h } from './dom.ts'
import type { Color, EndReason, PlayerInfo, Quality } from '../../../shared/types.ts'

export const SIDE: Record<Color, string> = { w: tr('Blancas', 'White'), b: tr('Negras', 'Black') }
export const other = (c: Color): Color => (c === 'w' ? 'b' : 'w')

/** Nombre para el cartel: sin la ruta del proveedor ni la coletilla de precio. */
export function posterName(label: string): string {
  const short = label.replace(/\s*\(gratis\)$/i, '').replace(/[/:]+$/, '')
  return short.split('/').pop() || label
}

export const QUALITY: Record<Quality, { mark: string; label: string }> = {
  brilliant: { mark: '!!', label: tr('Brillante', 'Brilliant') },
  best: { mark: '★', label: tr('La mejor', 'Best') },
  good: { mark: '', label: tr('Buena', 'Good') },
  inaccuracy: { mark: '?!', label: tr('Imprecisa', 'Inaccuracy') },
  mistake: { mark: '?', label: tr('Error', 'Mistake') },
  blunder: { mark: '??', label: tr('Pifia', 'Blunder') },
}

// U+FE0E pide el dibujo de texto: sin él algunos sistemas pintan el peón como emoji.
const WHITE: Record<string, string> = { K: '♔', Q: '♕', R: '♖', B: '♗', N: '♘', P: '♙' }
const BLACK: Record<string, string> = { K: '♚', Q: '♛', R: '♜', B: '♝', N: '♞', P: '♟' }
export const figure = (piece: string, color: Color): string => `${(color === 'w' ? WHITE : BLACK)[piece.toUpperCase()] ?? ''}\uFE0E`

/** Notación con figuras: Nf3 pasa a ♘f3 y e8=Q a e8=♕. */
export function figurine(san: string, color: Color): DocumentFragment {
  const out = document.createDocumentFragment()
  out.append(...san.split(/([KQRBN])/).filter(Boolean).map((part) => (/^[KQRBN]$/.test(part) ? h('span', { class: 'fig' }, figure(part, color)) : part)))
  return out
}

const NAMES: Record<string, string> = { K: tr('rey', 'king'), Q: tr('dama', 'queen'), R: tr('torre', 'rook'), B: tr('alfil', 'bishop'), N: tr('caballo', 'knight') }
/** La misma jugada, para lectores de pantalla. */
export function spoken(san: string): string {
  if (san.startsWith('O-O-O')) return tr('enroque largo', 'queenside castle')
  if (san.startsWith('O-O')) return tr('enroque corto', 'kingside castle')
  return san.replace(/^[KQRBN]/, (l) => `${NAMES[l]} `).replace('x', tr(' por ', ' takes ')).replace(/=([QRBN])/, (_, l: string) => tr(` corona ${NAMES[l]}`, ` promotes to ${NAMES[l]}`)).replace('+', tr(' jaque', ' check')).replace('#', tr(' jaque mate', ' checkmate'))
}

export function clock(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000))
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

export function endReason(reason: EndReason, winner: Color | null, players: Record<Color, PlayerInfo>): string {
  const won = winner ? posterName(players[winner].modelLabel) : ''
  const lost = winner ? posterName(players[other(winner)].modelLabel) : ''
  switch (reason) {
    case 'checkmate': return tr('Jaque mate.', 'Checkmate.')
    case 'stalemate': return tr('Rey ahogado: no quedaba ninguna jugada legal y el rey no estaba en jaque.', 'Stalemate. No legal moves and the king was not in check.')
    case 'repetition': return tr('La misma posición ha salido tres veces.', 'Threefold repetition.')
    case 'fifty': return tr('Cincuenta jugadas seguidas sin capturas ni avances de peón.', 'Fifty moves without a capture or pawn move.')
    case 'material': return tr('No quedan piezas suficientes para dar mate.', 'Insufficient mating material.')
    case 'resign': return tr(`${lost} abandona la partida.`, `${lost} resigns.`)
    case 'time': return tr(`A ${lost} se le acabó el tiempo de la jugada.`, `${lost} ran out of time.`)
    case 'illegal': return tr(`${lost} intentó cinco jugadas ilegales en el mismo turno.`, `${lost} tried five illegal moves in one turn.`)
    case 'silence': return tr(`${lost} dejó de mover, aunque el árbitro le insistió.`, `${lost} stopped moving despite reminders.`)
    case 'judges': return winner
      ? tr(`Se llegó al límite de jugadas y ${won} tenía la mejor posición.`, `At the move limit ${won} had the better position.`)
      : tr('Se llegó al límite de jugadas con la posición igualada.', 'The position was equal at the move limit.')
    case 'stopped': return tr('Has terminado la partida antes de tiempo.', 'Game stopped early.')
  }
}
