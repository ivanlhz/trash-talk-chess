import test from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { summarize, standings, type Result } from '../arena/results.ts'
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
