import type { GameRecord } from './history.ts'
import { Chess } from 'chess.js'
import type { Color, EndReason, LoggedEvent, PlayerInfo, Quality } from './types.ts'

const reasons: EndReason[] = ['checkmate','stalemate','repetition','fifty','material','resign','time','illegal','silence','judges','stopped']
const qualities: Quality[] = ['best','brilliant','good','inaccuracy','mistake','blunder']
const limit = 512 * 1024

// Lista explícita de datos públicos. Nunca se serializa el registro entero.
export async function pack(events: LoggedEvent[], includeChat = true): Promise<string> {
  const start = events[0], end = events.find(e => e.type === 'end')
  if (start?.type !== 'start' || !end) throw Error('Incomplete game')
  const rows: unknown[][] = []
  for (const e of events) {
    if (e.type === 'move') rows.push(['m', e.san, includeChat ? e.say : '', e.ms])
    if (includeChat && e.type === 'chat') rows.push(['c', e.color, e.text])
    if (e.type === 'eval') rows.push(['e', e.ply, e.cp, e.mate, e.win, e.quality, e.best, e.accuracy])
  }
  return encode(start.white, start.black, start.config.language, rows, includeChat ? end : { winner: end.winner, reason: end.reason })
}

// Los historiales antiguos solo conservan la notación. No inventamos chat ni evaluaciones.
export function packMoves(game: GameRecord): Promise<string> {
  return encode(game.white, game.black, 'es', game.san.map(san => ['m', san, '', 0]), game)
}

async function encode(white: PlayerInfo, black: PlayerInfo, language: string, rows: unknown[][],
  end: { winner: Color | null; reason: EndReason; lastWords?: string }): Promise<string> {
  const fighter = (p: PlayerInfo) => [p.modelLabel, p.company, p.accent, p.persona ?? '', p.effort ?? '']
  const bytes = new TextEncoder().encode(JSON.stringify([1, fighter(white), fighter(black), language, rows, end.winner, end.reason, end.lastWords]))
  if (bytes.length > limit) throw Error('Game too large')
  const compressed = new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip'))
  const data = new Uint8Array(await new Response(compressed).arrayBuffer())
  let binary = ''
  for (const byte of data) binary += String.fromCharCode(byte)
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
}

function check(ok: unknown): asserts ok { if (!ok) throw Error('Invalid replay') }
function validColor(c: unknown): c is Color { return c === 'w' || c === 'b' }
function player(row: unknown): PlayerInfo {
  check(Array.isArray(row) && row.length === 5 && row.every(v => typeof v === 'string' && v.length <= 512))
  const [modelLabel, company, accent, persona, effort] = row
  check(/^#(?:[a-f0-9]{3}){1,2}$/i.test(accent))
  return { provider: '', model: modelLabel, modelLabel, company, accent: accent.length === 4 ? accent.replace(/[a-f0-9]/gi, '$&$&') : accent, persona, effort, billing: 'unknown' }
}

// Un enlace externo no puede inyectar sucesos del servidor. chess.js reconstruye la posición.
export async function unpack(encoded: string): Promise<LoggedEvent[]> {
  check(encoded.length <= limit && /^[\w-]+$/.test(encoded))
  const binary = atob(encoded.replaceAll('-', '+').replaceAll('_', '/'))
  const reader = new Blob([Uint8Array.from(binary, c => c.charCodeAt(0))]).stream().pipeThrough(new DecompressionStream('gzip')).getReader()
  const bytes = new Uint8Array(limit)
  let size = 0
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    if (size + value.length > limit) { await reader.cancel(); throw Error('Game too large') }
    bytes.set(value, size)
    size += value.length
  }
  const [version, w, b, language, rows, winner, reason, lastWords] = JSON.parse(new TextDecoder().decode(bytes.subarray(0, size)))
  check(version === 1 && (language === 'es' || language === 'en') && Array.isArray(rows) && rows.length <= 5000)
  check((winner === null || validColor(winner)) && reasons.includes(reason) && (lastWords === null || typeof lastWords === 'string'))
  const white = player(w), black = player(b)
  const config = { white, black, language, games: 1, moveSeconds: 0, maxMoves: 0 }
  const chess = new Chess()
  let t = 0, ply = 0
  const events: LoggedEvent[] = [{ type: 'start', t, white, black, config, id: 'replay', fen: chess.fen() }]
  for (const row of rows) {
    check(Array.isArray(row))
    if (row[0] === 'c') {
      check(validColor(row[1]) && typeof row[2] === 'string' && row[2].length <= 1024)
      events.push({ type: 'chat', t, color: row[1], text: row[2] })
    } else if (row[0] === 'e') {
      const [, n, cp, mate, win, quality, best, accuracy] = row
      check(Number.isInteger(n) && n > 0 && n <= ply && Number.isFinite(cp) && (mate === null || Number.isFinite(mate)))
      check(Number.isFinite(win) && win >= 0 && win <= 100 && (quality === null || qualities.includes(quality)))
      check((best === null || typeof best === 'string') && (accuracy === null || Number.isFinite(accuracy)))
      events.push({ type: 'eval', t, ply: n, cp, mate, win, quality, best, accuracy })
    } else {
      const [, san, say, ms] = row
      check(row[0] === 'm' && typeof san === 'string' && san.length <= 16 && typeof say === 'string' && say.length <= 1024)
      check(Number.isFinite(ms) && ms >= 0 && ms < 1e10 && ply < 1000)
      const move = chess.move(san, { strict: true })
      const { color, from, to, piece, captured, promotion } = move
      events.push({ type: 'turn', t, color, ply: ply++ })
      t += Math.max(650, Math.min(ms, 4000))
      events.push({ type: 'move', t, ply, color, san: move.san, from, to, piece, captured, promotion, say, ms, thought: '',
        capturedSquare: captured ? (move.isEnPassant() ? to[0]! + from[1]! : to) : undefined,
        castle: move.isKingsideCastle() ? 'k' : move.isQueensideCastle() ? 'q' : undefined,
        fen: chess.fen(), check: chess.isCheck(), mate: chess.isCheckmate() })
    }
  }
  events.push({ type: 'end', t, winner, reason, lastWords: lastWords ?? undefined })
  return events
}
