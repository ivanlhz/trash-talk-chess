import test from 'node:test'
import assert from 'node:assert/strict'
import type { LoggedEvent, PlayerInfo } from '../../../shared/types.ts'
import type { PlayerConfig } from '../../../shared/types.ts'
import { rematchPlayer, type SetupData } from './choice.ts'
import { contrast, distance, INK, resolveAccents } from './color.ts'
import { EventQueue } from './queue.ts'
import { Inbox } from './inbox.ts'
import { atLeast, dollars, jointCost } from './numbers.ts'
import { eventSound, Sound } from './sound.ts'
import { sorted } from './sort.ts'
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

test('la conversación guarda cada frase en orden y se salta las vacías', () => {
  const state = start()
  for (const event of [move(0), move(1), move(2, { say: '' })]) reduce(state, event)
  reduce(state, { type: 'chat', color: 'w', text: 'extra', t: 0 })
  assert.deepEqual(state.chat, [{ color: 'w', text: 's0' }, { color: 'b', text: 's1' }, { color: 'w', text: 'extra' }])
})

test('cada suceso tiene su sonido, y una captura con enroque o coronación no se confunde', () => {
  assert.deepEqual([{}, { captured: 'p' }, { castle: 'k' }, { captured: 'r', promotion: 'q' }].map((extra) => eventSound(move(0, extra))), ['move', 'capture', 'castle', 'promote'])
  const judged = (quality: 'blunder' | 'mistake' | 'good' | 'brilliant') => eventSound({ type: 'eval', ply: 1, cp: 0, mate: null, win: 50, quality, best: null, accuracy: 90, t: 0 })
  assert.deepEqual([judged('blunder'), judged('mistake'), judged('brilliant'), judged('good')], ['blunder', 'mistake', 'brilliant', null])
  assert.equal(eventSound({ type: 'think', color: 'w', text: 'x', t: 0 }), null)
})

test('un coste que falta se dice: ni cero ni una suma que parezca completa', () => {
  assert.equal(jointCost([null, null]), 'Sin datos')
  assert.equal(jointCost([1, null]), 'Al menos 1,00 $')
  assert.equal(jointCost([1, 2]), '3,00 $')
  assert.equal(atLeast(null, 6, dollars), 'Sin datos')
  assert.equal(atLeast(13, 5, dollars), 'Al menos 13,00 $')
  assert.equal(atLeast(0, 0, dollars), '0 $')
})

test('la revancha nunca cambia de rival sin avisar', () => {
  const data: SetupData = { personas: [{ id: 'serio', label: 'Serio' }], providers: [
    { id: 'a', label: 'A', company: 'A', accent: '#fff', hint: '', status: 'ready', models: [{ id: 'nuevo', label: 'Nuevo', efforts: ['low', 'medium'] }] },
    { id: 'off', label: 'Off', company: 'O', accent: '#fff', hint: '', status: 'needs', models: [{ id: 'x', label: 'X' }] },
  ] }
  const wanted = (provider: string, model: string, effort = ''): PlayerConfig => ({ provider, model, modelLabel: model, effort, persona: 'serio' })
  const usual = wanted('a', 'nuevo', 'medium')
  assert.deepEqual(rematchPlayer(data, wanted('a', 'nuevo', 'low'), usual), { player: { ...wanted('a', 'nuevo', 'low'), modelLabel: 'Nuevo' }, problem: null })
  for (const gone of [wanted('a', 'retirado'), wanted('off', 'x')]) {
    const { player, problem } = rematchPlayer(data, gone, usual)
    assert.equal(player.model, '', 'sin modelo no se puede empezar')
    assert.match(problem!, new RegExp(`^${gone.model} ya no está disponible`))
  }
  assert.match(rematchPlayer(data, wanted('a', 'nuevo', 'max'), usual).problem!, /esfuerzo medio/)
})

test('durante un cambio de pantalla los sucesos esperan y llegan todos en orden', () => {
  const seen: (number | string)[] = []
  let nested = () => {}
  const inbox = new Inbox<number>((n) => { seen.push(n); if (n === 2) nested = inbox.hold(() => seen.push('otra')) })
  const [first, second] = [inbox.hold(() => seen.push('a')), inbox.hold(() => { seen.push('b'); throw new Error('x') })]
  for (const n of [1, 2, 3]) inbox.receive(n)
  first()
  assert.deepEqual(seen, ['a'], 'con otro cambio pendiente siguen esperando')
  assert.throws(second)
  assert.deepEqual(seen, ['a', 'b', 1, 2], 'un fallo no los pierde, y una entrega puede empezar otro cambio')
  inbox.receive(4)
  nested()
  assert.deepEqual(seen, ['a', 'b', 1, 2, 'otra', 3, 4])
})

test('silenciar corta lo que suena y lo programado, y se recuerda', async () => {
  const param = () => ({ value: 1, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {}, cancelScheduledValues() {}, setTargetAtTime(v: number) { this.value = v } })
  const gains: { gain: ReturnType<typeof param>; to: unknown[]; cut: boolean }[] = []
  const node = () => ({ gain: param(), frequency: param(), to: [] as unknown[], cut: false, connect(n: unknown) { this.to.push(n); return n }, disconnect() { this.cut = true }, start() {}, stop() {} })
  class FakeAudio {
    state = 'running'; currentTime = 0; sampleRate = 100; destination = {}
    createGain() { const n = node(); gains.push(n); return n }
    createDynamicsCompressor = node; createOscillator = node; createBiquadFilter = node; createBufferSource = node
    createBuffer = () => ({ getChannelData: () => [] })
  }
  const store = new Map<string, string>()
  const heard: Record<string, () => void> = {}
  const fakes = { AudioContext: FakeAudio, localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) }, addEventListener: (type: string, run: () => void) => { heard[type] = run }, document: { hidden: false, addEventListener() {} } }
  const before = Object.fromEntries(Object.keys(fakes).map((k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)]))
  for (const [k, value] of Object.entries(fakes)) Object.defineProperty(globalThis, k, { value, configurable: true, writable: true })
  try {
    const sound = new Sound()
    heard.pointerdown!()
    const out = gains[0]!
    sound.play('fall', 0.7)
    assert.ok(gains.some((g) => g.to.includes(out)), 'el efecto sale por la salida de efectos')
    sound.toggle()
    assert.equal(out.gain.value, 0)
    await new Promise((resolve) => setTimeout(resolve, 200))
    assert.ok(out.cut, 'lo programado ya no tiene por dónde sonar')
    const count = gains.length
    sound.play('win')
    assert.equal(gains.length, count, 'apagado no programa nada')
    assert.equal(new Sound().on, false)
    sound.toggle()
    assert.ok(gains.length > count && gains.slice(count).every((g) => !g.to.includes(out)), 'al encender usa una salida nueva')
  } finally {
    for (const [k, d] of Object.entries(before)) if (d) Object.defineProperty(globalThis, k, d); else delete (globalThis as Record<string, unknown>)[k]
  }
})

test('la pausa no cuenta en el tiempo de la jugada', () => {
  const state = start()
  reduce(state, { type: 'turn', color: 'w', ply: 0, t: 1000 })
  reduce(state, { type: 'paused', color: 'w', message: 'x', t: 3000 })
  reduce(state, { type: 'resumed', t: 13_000 })
  assert.equal(13_000 - state.turnAt, 2000)
})

test('la tabla se ordena en los dos sentidos y deja al final lo que no tiene dato', () => {
  const rows = [3, null, 10, 1]
  assert.deepEqual(sorted(rows, (n) => n, 'ascending'), [1, 3, 10, null])
  assert.deepEqual(sorted(rows, (n) => n, 'descending'), [10, 3, 1, null])
  assert.deepEqual(sorted(['Opus 10', 'Opus 9'], (n) => n, 'ascending'), ['Opus 9', 'Opus 10'])
  assert.deepEqual(rows, [3, null, 10, 1], 'no toca la lista original')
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
