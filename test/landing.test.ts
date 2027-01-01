import { publicStats } from '../shared/publicStats.ts'
import { toRecord } from '../server/history.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { duels, summarize, standings, type Result } from '../arena/results.ts'
import { pack, unpack } from '../shared/spectator.ts'

test('el índice público solo contiene resultados y coincide con las repeticiones disponibles', async () => {
  const games: Result[] = JSON.parse(readFileSync('resultados/index.json', 'utf8'))
  assert.equal(new Set(games.map(g => g.id)).size, games.length)
  for (const game of games) {
    assert.deepEqual(Object.keys(game).sort(), ['b','id','moves','reason','w','winner'])
    assert.doesNotMatch(game.w + game.b, /stockfish/i)
  }
  for (const file of readdirSync('resultados').filter(f => f.endsWith('.txt'))) {
    const log = await unpack(readFileSync('resultados/' + file, 'utf8').trim())
    const game = summarize(log)
    assert.equal(game.moves, Math.ceil(log.filter(e => e.type === 'move').length / 2))
    assert.equal(game.practice, false)
    const id = file.slice(0, -4)
    const { w, b, moves, winner, reason } = game
    assert.deepEqual(games.find(g => g.id === id), { id, w, b, moves, winner, reason })
  }
  assert.ok(games.length > 0)
  const table = standings(games)
  assert.equal(table.reduce((sum, p) => sum + p.points, 0), games.length)
  assert.equal(table.reduce((sum, p) => sum + p.played, 0), games.length * 2)
  assert.throws(() => summarize([]))
})

test('la demostración pública viene del duelo de Gemini guardado en Git', async () => {
  const events = JSON.parse(readFileSync('.harness/progress/results/F-028/partida-real.json', 'utf8'))
  const demo = summarize(await unpack(await pack(events)))
  assert.equal(demo.practice, false)
  assert.match(demo.w, /Gemini/)
  assert.match(demo.b, /Gemini/)
})


test('las estadísticas públicas conservan el consumo sin textos privados', () => {
  const events = JSON.parse(readFileSync('.harness/progress/results/F-028/partida-real.json', 'utf8'))
  const record = toRecord(events)!
  const stats = publicStats(record)
  assert.equal(stats.w.usage?.cost, record.white.stats.usage?.cost)
  assert.equal(stats.b.accuracy, record.black.stats.accuracy)
  assert.equal(stats.w.moves + stats.b.moves, record.san.length)
  assert.ok(!JSON.stringify(stats).includes('thought'))
  assert.ok(!JSON.stringify(stats).includes(record.white.modelLabel))
})

test('un duelo sin chat conserva el análisis y omite frases y despedidas', async () => {
  const events = JSON.parse(readFileSync('.harness/progress/results/F-028/partida-real.json', 'utf8'))
  events.find((e: { type: string }) => e.type === 'end').lastWords = 'PRIVATE'
  const log = await unpack(await pack(events, false))
  assert.ok(log.some(e => e.type === 'eval'))
  assert.ok(log.some(e => e.type === 'move' && e.ms > 0))
  assert.ok(log.every(e => e.type !== 'chat' && (e.type !== 'move' || !e.say) && (e.type !== 'end' || !e.lastWords)))
})

import { model, accepts } from '../arena/results.ts'
test('filtros por modelo, esfuerzo del mismo jugador y búsqueda de pareja', () => {
  const g = { w: 'Opus 5.6 · high', b: 'GPT-6.3-Astra · medium', winner: 'w' as const }
  assert.equal(model(g.w), 'Opus 5.6')
  assert.ok(accepts(g, 'opus gpt astra', 'Opus 5.6', 'high', 'w'))
  assert.ok(!accepts(g, '', 'Opus 5.6', 'medium', ''))
  assert.ok(!accepts(g, '', '', '', 'draw'))
})

test('duels keep effort attached to each model across color reversals', () => {
  const w = 'A · high', b = 'B · medium'
  const groups = duels([{w,b}, {w:b,b:w}, {w:'A · medium',b:'B · high'}])
  assert.deepEqual(groups.map(g => g.length), [2,1])
})
