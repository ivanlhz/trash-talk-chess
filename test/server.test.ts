import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'

const PORT = 4397
const base = `http://127.0.0.1:${PORT}`
// Carpeta temporal propia: otra partida abierta en el equipo no altera la prueba.
const TEMP = mkdtempSync(path.join(tmpdir(), 'prueba-trash-talk-chess-'))
const folders = () => readdirSync(TEMP).filter((n) => /^trash-talk-chess-[A-Za-z0-9]{6}$/.test(n))
const raw = (route: string, headers = {}) => new Promise<number>((resolve, reject) => {
  request({ host: '127.0.0.1', port: PORT, path: route, headers }, (r) => { r.resume(); resolve(r.statusCode!) }).on('error', reject).end()
})
const post = (route: string, body: unknown = {}) => fetch(base + route, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
const history = async () => (await fetch(base + '/api/history')).json() as Promise<any>
const player = (provider: string) => ({ provider, model: 'medio' })
const snapshot = (origin?: string) => new Promise<any>((resolve, reject) => {
  const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws`, { headers: origin ? { origin } : {} } as never)
  ws.onmessage = (m) => { resolve(JSON.parse(m.data as string)); ws.close() }
  ws.onerror = () => reject(new Error('rechazado'))
})

test('servidor: rutas rotas, orígenes, direcciones MCP y partidas simultáneas', { timeout: 30_000 }, async () => {
  const server = spawn(process.execPath, [path.join(import.meta.dirname, '..', 'server', 'index.ts')], { env: { ...process.env, PORT: String(PORT), TEMP, TMP: TEMP, TMPDIR: TEMP, DATA_DIR: path.join(TEMP, 'datos'), SERIES_BREAK_MS: '300' }, stdio: ['ignore', 'pipe', 'inherit'] })
  try {
    await new Promise((resolve) => server.stdout.once('data', resolve))
    assert.equal(await raw('/%'), 400)
    assert.equal(await raw('/%', { host: 'malo.example' }), 403)
    assert.equal(await raw('/api/setup', { origin: 'http://localhost:9999' }), 403)

    await post('/api/match', { white: player('external'), black: player('external') })
    assert.equal((await snapshot(base)).invites.length, 2)
    await assert.rejects(snapshot())
    await assert.rejects(snapshot('http://localhost:9999'))

    // Dos arranques casi a la vez: solo puede quedar viva la última partida.
    await Promise.all([post('/api/match', { white: player('sparring'), black: player('sparring') }), post('/api/match', { white: player('sparring'), black: player('sparring') })])
    await new Promise((r) => setTimeout(r, 1000))
    await post('/api/stop')
    const last = (await snapshot(base)).events.at(-1)
    assert.equal(last.type, 'end')
    assert.equal((await history()).games, 0, 'una partida parada no cuenta')
    assert.equal((await post('/api/match', { white: player('external'), black: player('sparring'), games: 3 })).status, 400)

    // Serie de dos partidas de una jugada: colores alternos, y ambas en el historial.
    await post('/api/match', { white: player('sparring'), black: { provider: 'sparring', model: 'dificil' }, maxMoves: 1, games: 2 })
    assert.deepEqual((await snapshot(base)).series, { total: 2, game: 1, score: { w: 0, b: 0, draws: 0 }, next: true })
    let after = await history()
    for (let i = 0; i < 80 && after.games < 2; i++) { await new Promise((r) => setTimeout(r, 250)); after = await history() }
    assert.equal(after.duels[0].games, 2)
    assert.equal(after.duels[0].whiteA, 1)
    const latest = after.played[0]
    assert.equal(latest.replay, true)
    assert.deepEqual(latest.cost, { w: null, b: null }, 'sin consumo conocido el coste no se inventa')
    const log = await (await fetch(`${base}/api/games/${latest.id}`)).json() as any[]
    assert.deepEqual([log[0].type, log.at(-1).type, latest.san.length], ['start', log.at(-1).type === 'usage' ? 'usage' : 'end', 2])
    assert.equal(await raw('/api/games/..%2Fpartidas'), 404)
    assert.equal(await raw('/api/games/20000101000000-abcd'), 404)
    const second = await snapshot(base)
    assert.equal(second.events[0].white.model, 'dificil')
    assert.deepEqual([second.series.game, second.series.next], [2, false])

    // Terminar corta la serie: no arranca la siguiente.
    await post('/api/match', { white: player('sparring'), black: player('sparring'), games: 5 })
    await post('/api/stop')
    await new Promise((r) => setTimeout(r, 600))
    const cut = await snapshot(base)
    assert.deepEqual([cut.series.next, cut.series.game, cut.events.at(-1).type], [false, 1, 'end'])
    let left: string[] = []
    for (let i = 0; i < 28; i++) { left = folders(); if (!left.length) break; await new Promise((r) => setTimeout(r, 250)) }
    assert.deepEqual(left, [], 'cada partida borra sus carpetas al acabar')
  } finally {
    server.kill()
    rmSync(TEMP, { recursive: true, force: true, maxRetries: 5 })
  }
})
