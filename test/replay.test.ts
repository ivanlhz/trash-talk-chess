import test from 'node:test'
import assert from 'node:assert/strict'
import { Chess } from 'chess.js'
import { pgnGame, pgnName, toPgn } from '../shared/pgn.ts'
import { makeTape } from '../shared/replay.ts'
import type { LoggedEvent } from '../shared/types.ts'
import { play, setup } from './helpers.ts'

async function foolsMate(): Promise<LoggedEvent[]> {
  const [w, b] = [play('f3', 'g4'), play('e5', 'Qh4#')]
  const { match, events } = setup({ w, b }, {}, -120)
  await match.run()
  return events
}

test('el PGN lo lee otro programa, con resultado, evaluación, tiempo y chat', async () => {
  const events = await foolsMate()
  const second = events.find((e) => e.type === 'move' && e.ply === 2)
  if (second?.type === 'move') second.say = 'Cierro } y [%eval 9] "cuela"\nesto'
  const start = events[0]!
  if (start.type === 'start') { start.white.modelLabel = 'Un "modelo" \\ raro'; start.white.effort = 'low' }
  const pgn = toPgn(pgnGame(events)!)
  const chess = new Chess()
  chess.loadPgn(pgn)
  assert.deepEqual(chess.history(), ['f3', 'e5', 'g4', 'Qh4#'])
  const tags = chess.getHeaders()
  assert.equal(tags.Result, '0-1')
  assert.match(tags.Date!, /^\d{4}\.\d\d\.\d\d$/)
  assert.match(pgn, /^\[White "Un 'modelo' \/ raro \(low\)"\]$/m)
  assert.match(pgn, /1\. f3 \{ \[%eval -1\.20\] \[%emt 0:00:00\] hola \}\n1\.\.\. e5 \{ .* Cierro {2}y \[eval 9\] "cuela" esto \}/)
  assert.match(pgnName(pgnGame(events)!), /^\d{8}-[\w.-]+\.pgn$/)
})

test('PGN de una partida antigua sin registro y de una sin acabar', async () => {
  const { id, white, black } = pgnGame(await foolsMate())!
  const old = toPgn({ id, white, black, winner: null, reason: 'judges', moves: [{ san: 'e4' }, { san: 'e5' }] })
  assert.match(old, /\n1\. e4\ne5\n1\/2-1\/2\n$/)
  assert.match(old, /Termination "adjudication"/)
  assert.match(toPgn({ id, white, black, winner: null, reason: null, moves: [] }), /\n\*\n$/)
})

test('la repetición pega el análisis a su jugada, quita las pausas y acorta las esperas', async () => {
  const log = await foolsMate()
  const start = log[0]!
  const move = log.find((e) => e.type === 'move')!
  const score = log.find((e) => e.type === 'eval')!
  const turn = (ply: number, color: 'w' | 'b', t: number): LoggedEvent => ({ type: 'turn', color, ply, t })
  const tape = makeTape([
    { ...start, t: 0 }, { type: 'waiting', color: 'w', connected: true, t: 5 }, turn(0, 'w', 1000),
    { type: 'paused', color: 'w', message: 'x', t: 2000 }, { type: 'resumed', t: 62_000 },
    { type: 'think', color: 'w', text: 'a', t: 71_000 }, { ...move, t: 81_000 } as LoggedEvent, turn(1, 'b', 81_001), { ...score, t: 81_500 } as LoggedEvent,
    { type: 'end', winner: 'b', reason: 'resign', t: 82_001 },
  ])!
  assert.deepEqual(tape.events.map((e) => e.type), ['start', 'turn', 'think', 'move', 'eval', 'turn', 'end'])
  assert.deepEqual(tape.stops, [1, 7])
  assert.equal(tape.events[3]!.t, 21_000)
  assert.equal(Math.round(tape.waits.slice(2, 4).reduce((a, b) => a + b)), 4000, 'veinte segundos pensando caben en cuatro')
  assert.equal(tape.waits[6], 1000)
  assert.equal(makeTape([]), null)
  const late = makeTape([{ ...start, t: 0 }, turn(0, 'w', 1), { ...move, t: 2 } as LoggedEvent, { type: 'end', winner: 'b', reason: 'resign', t: 3 }, { type: 'usage', color: 'w', usage: { input: 1, cacheRead: 0, cacheWrite: 0, output: 1, reasoning: 0, cost: 1 }, t: 4 } as LoggedEvent])!
  assert.equal(late.stops.at(-1), 5, 'la última parada llega al final aunque después venga el consumo')
})
