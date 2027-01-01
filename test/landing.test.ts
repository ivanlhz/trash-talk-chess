import test from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { summarize, standings } from '../arena/results.ts'
import { unpack } from '../shared/spectator.ts'

test('cada resultado público viene de una repetición válida', async () => {
  const games = []
  for (const file of readdirSync('arena/games').filter(f => f.endsWith('.txt'))) {
    const log = await unpack(readFileSync('arena/games/' + file, 'utf8').trim())
    const game = summarize(log)
    assert.equal(game.moves, Math.ceil(log.filter(e => e.type === 'move').length / 2))
    games.push(game)
  }
  assert.ok(games.length > 0)
  const table = standings(games)
  assert.equal(table.reduce((sum, p) => sum + p.points, 0), games.length)
  assert.equal(table.reduce((sum, p) => sum + p.played, 0), games.length * 2)
  assert.throws(() => summarize([]))
})
