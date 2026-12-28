import { h } from './dom.ts'
import type { Color, EndReason, PlayerInfo, Quality } from '../../../shared/types.ts'

export const SIDE: Record<Color, string> = { w: 'Blancas', b: 'Negras' }
export const other = (c: Color): Color => (c === 'w' ? 'b' : 'w')

const EFFORTS: Record<string, string> = { low: 'Bajo', medium: 'Medio', high: 'Alto', xhigh: 'Muy alto', max: 'Máximo' }
export const effortLabel = (effort: string): string => EFFORTS[effort] ?? effort

/** Nombre para el cartel: sin la ruta del proveedor ni la coletilla de precio. */
export function posterName(label: string): string {
  const short = label.replace(/\s*\(gratis\)$/i, '').replace(/[/:]+$/, '')
  return short.split('/').pop() || label
}

export const QUALITY: Record<Quality, { mark: string; label: string }> = {
  brilliant: { mark: '!!', label: 'Brillante' },
  best: { mark: '★', label: 'La mejor' },
  good: { mark: '', label: 'Buena' },
  inaccuracy: { mark: '?!', label: 'Imprecisa' },
  mistake: { mark: '?', label: 'Error' },
  blunder: { mark: '??', label: 'Pifia' },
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

const NAMES: Record<string, string> = { K: 'rey', Q: 'dama', R: 'torre', B: 'alfil', N: 'caballo' }
/** La misma jugada, para lectores de pantalla. */
export function spoken(san: string): string {
  if (san.startsWith('O-O-O')) return 'enroque largo'
  if (san.startsWith('O-O')) return 'enroque corto'
  return san.replace(/^[KQRBN]/, (l) => `${NAMES[l]} `).replace('x', ' por ').replace(/=([QRBN])/, (_, l: string) => ` corona ${NAMES[l]}`).replace('+', ' jaque').replace('#', ' jaque mate')
}

export function clock(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000))
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

export function endReason(reason: EndReason, winner: Color | null, players: Record<Color, PlayerInfo>): string {
  const won = winner ? posterName(players[winner].modelLabel) : ''
  const lost = winner ? posterName(players[other(winner)].modelLabel) : ''
  switch (reason) {
    case 'checkmate': return 'Jaque mate.'
    case 'stalemate': return 'Rey ahogado: no quedaba ninguna jugada legal y el rey no estaba en jaque.'
    case 'repetition': return 'La misma posición ha salido tres veces.'
    case 'fifty': return 'Cincuenta jugadas seguidas sin capturas ni avances de peón.'
    case 'material': return 'No quedan piezas suficientes para dar mate.'
    case 'resign': return `${lost} abandona la partida.`
    case 'time': return `A ${lost} se le acabó el tiempo de la jugada.`
    case 'illegal': return `${lost} intentó cinco jugadas ilegales en el mismo turno.`
    case 'silence': return `${lost} dejó de mover, aunque el árbitro le insistió.`
    case 'judges': return winner
      ? `Se llegó al límite de jugadas y ${won} tenía la mejor posición.`
      : 'Se llegó al límite de jugadas con la posición igualada.'
    case 'stopped': return 'Has terminado la partida antes de tiempo.'
  }
}
