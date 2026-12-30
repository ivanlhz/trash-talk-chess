// Prepara el registro de una partida acabada para volver a verla.
import type { LoggedEvent } from './types.ts'

/** Lo que tarda en pantalla, como mucho, lo que un jugador tardó en pensar. */
const LONGEST_THINK_MS = 4000

export interface Tape {
  events: LoggedEvent[]
  /** `stops[n]`: cuántos sucesos hay que aplicar para ver la posición tras `n` medias jugadas. El último incluye el final. */
  stops: number[]
  /** Espera antes de cada suceso, a velocidad normal. */
  waits: number[]
}

export function makeTape(log: LoggedEvent[]): Tape | null {
  if (log[0]?.type !== 'start' || log.at(-1) === undefined) return null
  const scores = new Map(log.flatMap((e) => (e.type === 'eval' ? [[e.ply, e] as const] : [])))
  const events: LoggedEvent[] = []
  let skipped = 0
  let pausedAt: number | null = null
  for (const event of log) {
    // Las pausas y conexiones fueron cosa del directo: se quitan junto con el tiempo que duraron.
    if (event.type === 'paused') { pausedAt ??= event.t; continue }
    if (event.type === 'resumed') { if (pausedAt !== null) skipped += event.t - pausedAt; pausedAt = null; continue }
    if (event.type === 'waiting' || event.type === 'eval') continue
    const t = event.t - skipped
    events.push({ ...event, t })
    // El análisis llegaba con el turno siguiente ya empezado: aquí va pegado a su jugada.
    const score = event.type === 'move' ? scores.get(event.ply) : undefined
    if (score) events.push({ ...score, t })
  }
  const stops: number[] = []
  events.forEach((event, i) => {
    if (event.type === 'move') stops.push(events[i + 1]?.type === 'eval' ? i + 2 : i + 1)
  })
  const firstTurn = events.findIndex((e) => e.type === 'turn')
  stops.unshift(firstTurn < 0 ? 1 : firstTurn)
  // Tras el final aún puede venir el consumo de la última respuesta.
  if (events.some((e) => e.type === 'end') || stops.length === 1) stops[stops.length - 1] = events.length

  const waits = events.map(() => 0)
  let turn = -1
  events.forEach((event, i) => {
    if (event.type === 'turn') turn = i
    if (event.type !== 'move' && event.type !== 'end') return
    if (turn < 0) return
    const scale = Math.min(1, LONGEST_THINK_MS / Math.max(1, event.t - events[turn]!.t))
    for (let k = turn + 1; k <= i; k++) waits[k] = Math.max(0, events[k]!.t - events[k - 1]!.t) * scale
    turn = -1
  })
  return { events, stops, waits }
}
