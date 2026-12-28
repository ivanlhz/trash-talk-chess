import test from 'node:test'
import assert from 'node:assert/strict'
import { relativeElo } from '../shared/elo.ts'

const pair = (a: string, b: string, points: number, games: number) => ({ a, b, points, games })

test('el ELO reparte la diferencia alrededor de 1500 y el margen baja al jugar más', () => {
  const few = relativeElo([pair('a', 'b', 7, 10)])
  const many = relativeElo([pair('a', 'b', 700, 1000)])
  const [a, b] = [few.get('a')!, few.get('b')!]
  assert.ok(Math.abs(a.rating + b.rating - 3000) < 1e-6)
  assert.ok(a.rating - b.rating > 135 && a.rating - b.rating < 170)
  assert.ok(a.margin > 100 && a.margin < 130)
  // Con mil partidas manda el resultado: 70 % son 147 puntos.
  assert.ok(Math.abs(many.get('a')!.rating - many.get('b')!.rating - 147.2) < 1)
  assert.ok(many.get('a')!.margin < 13)
})

test('empatar deja a los dos en 1500 y ganarlo todo no da infinito', () => {
  assert.ok(Math.abs(relativeElo([pair('a', 'b', 5, 10)]).get('a')!.rating - 1500) < 1e-6)
  const { rating, margin, sweep } = relativeElo([pair('a', 'b', 0, 200)]).get('b')!
  assert.ok(Number.isFinite(rating) && rating > 1800 && rating < 2300)
  assert.ok(margin > 100 && sweep)
})

test('compara a quienes solo comparten rival y no depende del orden', () => {
  const games = [pair('a', 'b', 8, 10), pair('b', 'c', 8, 10), pair('d', 'e', 3, 6)]
  const elo = relativeElo(games)
  assert.ok(elo.get('a')!.rating > elo.get('b')!.rating && elo.get('b')!.rating > elo.get('c')!.rating)
  assert.equal(elo.get('a')!.group, elo.get('c')!.group)
  assert.notEqual(elo.get('a')!.group, elo.get('d')!.group)
  assert.ok(Math.abs(relativeElo(games.toReversed()).get('a')!.rating - elo.get('a')!.rating) < 1e-6)
})

test('las partidas contra uno mismo no cuentan', () => {
  assert.equal(relativeElo([pair('a', 'a', 4, 6)]).size, 0)
  assert.equal(relativeElo([pair('a', 'a', 4, 6), pair('a', 'b', 1, 2)]).get('a')!.games, 2)
})
