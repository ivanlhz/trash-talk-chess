import test from 'node:test'
import assert from 'node:assert/strict'
import { classify, Engine, isSacrifice } from '../server/engine.ts'

test('Stockfish ve el mate en uno y puntúa siempre desde las blancas', async () => {
  const engine = new Engine()
  try {
    const black = await engine.analyse('rnbqkbnr/pppp1ppp/8/4p3/6P1/5P2/PPPPP2P/RNBQKBNR b KQkq - 0 2', 200)
    assert.equal(black.best, 'd8h4')
    assert.equal(black.mate, -1)
  } finally { engine.close() }
})

test('clasificación', () => {
  const s = (cp: number) => ({ cp, mate: null, best: 'x' })
  assert.equal(classify(s(0), s(-600), 'w', false, false), 'blunder')
  assert.equal(classify(s(0), s(-600), 'b', true, false), 'best')
  assert.equal(classify(s(50), s(60), 'w', true, true), 'brilliant')
})

test('sacrificio: dama ofrecida sí, cambio de iguales no', () => {
  assert.equal(isSacrifice('4k3/8/8/3p4/4Q3/8/8/4K3 b - - 0 1', 'e4', 'q'), true)
  assert.equal(isSacrifice('4k3/8/5n2/8/4N3/3P4/8/4K3 b - - 0 1', 'e4', 'n'), false)
})
