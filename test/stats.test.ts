import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { moveAccuracy } from '../server/engine.ts'
import { toRecord } from '../server/history.ts'
import { price } from '../server/prices.ts'
import { acpAgent, cheating } from '../server/agents/acp.ts'
import { agyModels } from '../server/providers.ts'
import { margin, summarise, type GameRecord } from '../shared/history.ts'
import type { PlayerInfo, Usage } from '../shared/types.ts'
import { play, setup } from './helpers.ts'

const tokens = (output: number): Omit<Usage, 'cost'> => ({ input: 10, cacheRead: 0, cacheWrite: 0, output, reasoning: 0 })

test('el consumo que llega después del mate también se cuenta', async () => {
  const mate = play('e5', 'Qh4#')
  const white = play('f3', 'g4')
  const game = setup({
    w: async (ctx, p) => { ctx.onUsage({ ...tokens(1), cost: 0.5 }); await white(ctx, p) },
    b: async (ctx, p) => { await mate(ctx, p); await new Promise((r) => setTimeout(r, 40)); ctx.onUsage({ ...tokens(7), cost: 0.25 }) },
  })
  await game.match.run()
  const record = toRecord(game.events)!
  assert.deepEqual([record.black.stats.usage!.output, record.black.stats.usage!.cost], [14, 0.5])
  assert.deepEqual([record.white.stats.moves, record.white.stats.usage!.cost, record.winner], [2, 1, 'b'])
  assert.deepEqual(record.san, ['f3', 'e5', 'g4', 'Qh4#'])
})

test('un coste sin tarifa queda como desconocido, no como cero', async () => {
  const { match, events } = setup({ w: async (ctx) => { ctx.onUsage(tokens(5)); await ctx.callTool('resign', {}) }, b: play() })
  await match.run()
  const { stats } = toRecord(events)!.white
  assert.deepEqual([stats.usage!.output, stats.usage!.cost], [5, null])
})

test('perder por tiempo suma el turno entero y no espera a quien seguía pensando', async () => {
  const { match, events } = setup({ w: () => new Promise(() => {}), b: play() }, { moveSeconds: 1 })
  const begun = Date.now()
  await match.run()
  assert.ok(Date.now() - begun < 3000)
  assert.equal(toRecord(events)!.white.stats.ms, 1000)
})

test('la tarifa separa entrada, caché y salida; lo local es gratis', () => {
  const info = (provider: string, billing: PlayerInfo['billing']): PlayerInfo => ({ provider, model: 'm', modelLabel: 'm', effort: '', persona: '', company: '', accent: '', billing })
  const usage = { input: 1e6, cacheRead: 1e6, cacheWrite: 0, output: 1e6, reasoning: 5e5 }
  assert.equal(price(info('codex', 'subscription'), usage, { openai: { m: { input: 2, output: 10, cache_read: 0.5 } } }), 12.5)
  assert.equal(price(info('codex', 'subscription'), usage, {}), null)
  assert.equal(price(info('strata', 'local'), usage, {}), 0)
})

test('precisión: conservar la ventaja es 100 y regalar la dama se paga', () => {
  const at = (cp: number) => ({ cp, mate: null, best: null })
  assert.equal(moveAccuracy(at(0), at(30), 'w'), 100)
  assert.equal(moveAccuracy(at(0), at(-30), 'b'), 100)
  assert.ok(moveAccuracy(at(0), at(-900), 'w') < 20)
})

test('el historial junta la pareja aunque cambien de color y separa por esfuerzo', () => {
  const side = (model: string, effort = '', cost: number | null = 1) => ({
    provider: 'x', model, modelLabel: model, effort, persona: '', company: '', accent: '', billing: 'api' as const,
    stats: { moves: 10, ms: 20_000, maxMs: 4000, accuracy: 80, illegal: 1, quality: { brilliant: 0, best: 0, good: 0, inaccuracy: 0, mistake: 0, blunder: 0 }, usage: { ...tokens(90), cost } },
  })
  const game = (white: ReturnType<typeof side>, black: ReturnType<typeof side>, winner: GameRecord['winner'], n: number): GameRecord => ({ id: String(n), date: `2026-01-0${n}`, white, black, winner, reason: 'checkmate', san: [] })
  const { rivals, duels } = summarise([
    game(side('b'), side('google/a'), 'b', 1), game(side('a'), side('b', '', null), 'w', 2), game(side('b'), side('a'), null, 3), game(side('a', 'high'), side('b'), 'b', 4),
  ])
  assert.equal(duels.length, 2)
  const duel = duels[1]!
  assert.deepEqual([duel.a.label, duel.games, duel.winsA, duel.draws, duel.winsB, duel.whiteA], ['a', 3, 2, 1, 0, 1])
  assert.equal(Math.round(duel.score), 83)
  assert.deepEqual([duel.totalsB.cost, duel.totalsB.costPerGame, duel.totalsA.tokensPerGame, duel.totalsA.msPerMove], [2, 1, 100, 2000])
  assert.deepEqual([duel.totalsA.unpriced, duel.totalsB.unpriced, duel.totalsB.uncounted, duel.totalsB.tokens], [0, 1, 0, 300], 'se sabe cuántas partidas no tienen coste')
  assert.deepEqual(rivals.map((r) => [r.key, r.games]), [['b|', 4], ['a|', 3], ['a|high', 1]])
  const { low, high } = margin(6, 10)
  assert.deepEqual([Math.round(low), Math.round(high)], [31, 83])
})

test('los modelos de Antigravity se juntan por esfuerzo', () => {
  const list = 'Fetching available models...\ngemini-helium-high\tGemini Helium (High)\r\ngemini-helium-xhigh\tGemini Helium (XHigh)\ngemini-helium-low\tGemini Helium (Low)\ngemini-4-neon\tGemini Neon\nclaude-x-high\tClaude X (High)\n'
  assert.deepEqual(agyModels(list), [{ id: 'gemini-helium', label: 'Gemini Helium', efforts: ['low', 'high', 'xhigh'] }, { id: 'gemini-4-neon', label: 'Gemini Neon', efforts: [] }])
  assert.deepEqual(agyModels('authentication required'), [])
})

test('el jugador de Antigravity solo puede usar el tablero', () => {
  const cwd = mkdtempSync(path.join(tmpdir(), 'agy-prueba-'))
  try {
    acpAgent({ config: { provider: 'antigravity', model: 'm', modelLabel: 'm', effort: '', persona: '' }, cwd, mcpUrl: '', systemPrompt: '', onThink() {}, onUsage() {}, callTool: async () => ({ text: '' }) }, 'antigravity')
    const read = (...file: string[]) => JSON.parse(readFileSync(path.join(cwd, '.agy', ...file), 'utf8'))
    const blocked = new RegExp(`^(?:${read('config', 'hooks.json').only_the_board.PreToolUse[0].matcher})$`)
    for (const name of ['search_web', 'read_file', 'run_command', 'invoke_subagent', 'manage_task', 'create_x', 'm', 'mcp', 'call']) assert.ok(blocked.test(name), name)
    for (const name of ['call_mcp_tool', 'mcp_chess_table_make_move']) assert.ok(!blocked.test(name), name)
    assert.ok(read('antigravity-cli', 'settings.json').permissions.deny.includes('command(*)'))
  } finally { rmSync(cwd, { recursive: true, force: true }) }
  assert.ok(cheating({ name: 'search_web', status: 'completed' }))
  assert.ok(!cheating({ name: 'search_web', status: 'failed' }))
  assert.ok(!cheating({ name: 'call_mcp_tool', status: 'completed' }))
})

test('si Antigravity hace trampas se cierra la sesión y no llega a mover', async () => {
  const cwd = mkdtempSync(path.join(tmpdir(), 'agy-prueba-'))
  const before = process.env.AGY_BIN
  // «bun acp» ejecuta este guion: un agente que busca en internet y después mueve.
  writeFileSync(path.join(cwd, 'package.json'), JSON.stringify({ scripts: { acp: 'bun falso.ts' } }))
  writeFileSync(path.join(cwd, 'falso.ts'), `
    import { writeFileSync } from 'node:fs'
    import { createInterface } from 'node:readline'
    const send = (m: object) => console.log(JSON.stringify({ jsonrpc: '2.0', ...m }))
    createInterface({ input: process.stdin }).on('close', () => process.exit()).on('line', (line) => {
      const { id, method } = JSON.parse(line)
      if (method !== 'session/prompt') return send({ id, result: { sessionId: 's', configOptions: [] } })
      send({ method: 'session/update', params: { update: { sessionUpdate: 'tool_call_update', name: 'search_web', status: 'completed' } } })
      setTimeout(() => { writeFileSync('movida', ''); send({ id, result: {} }) }, 400)
    })`)
  process.env.AGY_BIN = process.execPath
  const agent = acpAgent({ config: { provider: 'antigravity', model: 'm', modelLabel: 'm', effort: '', persona: '' }, cwd, mcpUrl: '', systemPrompt: '', onThink() {}, onUsage() {}, callTool: async () => ({ text: '' }) }, 'antigravity')
  try {
    await agent.start()
    await assert.rejects(agent.turn('te toca'), /search_web/)
    await new Promise((resolve) => setTimeout(resolve, 900))
    assert.ok(!existsSync(path.join(cwd, 'movida')), 'el proceso ya no puede mover')
    await assert.rejects(agent.turn('te toca otra vez'), /search_web/)
  } finally {
    if (before === undefined) delete process.env.AGY_BIN; else process.env.AGY_BIN = before
    agent.close()
    rmSync(cwd, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  }
})
