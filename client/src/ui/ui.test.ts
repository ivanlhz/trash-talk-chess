import test from 'node:test'
import assert from 'node:assert/strict'
import type { LoggedEvent, PlayerInfo } from '../../../shared/types.ts'
import { contrast, distance, INK, resolveAccents } from './color.ts'
import { EventQueue } from './queue.ts'
import { begin, material, reduce } from './state.ts'

const ACCENTS = ['#e07a52', '#2fc39a', '#5b93ff', '#f2c14b', '#b58cff', '#d9dde3', '#ff7fa8', '#9fb3c8']
const player = (company: string): PlayerInfo => ({ provider: 'x', model: 'x', modelLabel: company, effort: '', persona: '', company, accent: '#e07a52', billing: 'api' })
const start = () => begin({ type: 'start', id: '20261228090000-ab', white: player('A'), black: player('B'), config: { white: player('A'), black: player('B'), language: 'es', moveSeconds: 300, maxMoves: 60, games: 1 }, fen: '' })
const move = (ply: number, extra: object = {}): LoggedEvent => ({ type: 'move', color: ply % 2 ? 'b' : 'w', ply, san: 'e4', from: 'e2', to: 'e4', piece: 'p', fen: `f${ply}`, check: false, mate: false, thought: '', say: `s${ply}`, ms: 1000, t: ply * 1000, ...extra })

test('cualquier pareja de rivales tiene dos colores distintos y legibles con tinta', () => {
  for (const white of ACCENTS) for (const black of ACCENTS) {
    const { w, b } = resolveAccents(white, black)
    assert.ok(distance(w, b) >= 0.13, `${white} contra ${black}`)
    assert.ok(contrast(w, INK) >= 4.5 && contrast(b, INK) >= 4.5)
  }
})

test('la conversación empareja cada réplica con su respuesta en orden', () => {
  const state = start()
  for (const event of [move(0), move(1), move(2)]) reduce(state, event)
  reduce(state, { type: 'chat', color: 'w', text: 'extra', t: 0 })
  assert.deepEqual(state.exchanges, [{ number: 1, w: ['s0'], b: ['s1'] }, { number: 2, w: ['s2', 'extra'], b: [] }])
})

test('la pausa no cuenta en el tiempo de la jugada', () => {
  const state = start()
  reduce(state, { type: 'turn', color: 'w', ply: 0, t: 1000 })
  reduce(state, { type: 'paused', color: 'w', message: 'x', t: 3000 })
  reduce(state, { type: 'resumed', t: 13_000 })
  assert.equal(13_000 - state.turnAt, 2000)
})

test('la ventaja de material sale del tablero', () => {
  assert.equal(material('4k3/8/8/8/8/8/8/QN2K2r w - - 0 1'), 7)
})

test('la cola respeta el orden y solo acelera con más de dos jugadas en espera', async () => {
  const seen: [number, boolean][] = []
  const queue = new EventQueue(async (event, hurry) => {
    await new Promise((resolve) => setTimeout(resolve, 2))
    if (event.type === 'move') seen.push([event.ply, hurry])
  })
  queue.push(move(0))
  for (let ply = 1; ply <= 4; ply++) queue.push(move(ply))
  await new Promise((resolve) => setTimeout(resolve, 80))
  assert.deepEqual(seen, [[0, false], [1, true], [2, true], [3, true], [4, true]])
  queue.push(move(5))
  await new Promise((resolve) => setTimeout(resolve, 20))
  assert.deepEqual(seen.at(-1), [5, false])
})
