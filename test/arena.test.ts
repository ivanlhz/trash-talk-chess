import { play, setup } from './helpers.ts'
import { pack, unpack } from '../shared/spectator.ts'
import { practiceLine } from '../server/agents/sparring.ts'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Chess } from 'chess.js'
import { describeState } from '../server/prompts.ts'

test('the chat cue uses a completed capture', () => {
  const chess = new Chess()
  for (const move of ['e4', 'd5', 'exd5']) chess.move(move)
  assert.match(describeState(chess, 'b', [], null), /Chat cue.*exd5.*capture/)
})


test('shared game keeps public moves and chat only', async () => {
  const { match, events } = setup({ w: play('f3', 'g4'), b: play('e5', 'Qh4#') })
  await match.run()
  const original = events.find(e => e.type === 'move')!
  if (original.type !== 'move') throw Error()
  original.thought = 'SECRET'
  original.say = '¡Qué suerte! ♟'
  const restored = await unpack(await pack(events))
  assert.equal(JSON.stringify(restored).includes('SECRET'), false)
  assert.equal(restored.find(e => e.type === 'move')?.say, original.say)
  assert.deepEqual(restored.filter(e => e.type === 'move').map(e => e.fen), events.filter(e => e.type === 'move').map(e => e.fen))
  assert.equal(restored.at(-1)?.type, 'end')
  await assert.rejects(pack(events.slice(0, 2)))
  await assert.rejects(unpack('bad'))
})

test('practice chat follows the last move in both languages', () => {
  const chess = new Chess()
  chess.move('e4')
  const prompt = describeState(chess, 'b', [], null)
  assert.match(practiceLine(prompt, true), /Was e4/)
  assert.match(practiceLine(prompt, false), /¿e4/)
})
