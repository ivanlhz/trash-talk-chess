import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { WebSocketServer, WebSocket } from 'ws'
import { summarise, type PlayedGame } from '../shared/history.ts'
import type { Color, MatchConfig, PlayerConfig, SeriesInfo } from '../shared/types.ts'
import { Engine } from './engine.ts'
import { hasLog, readAll, readLog, save, toRecord } from './history.ts'
import { Match } from './match.ts'
import { handleMcp } from './mcp.ts'
import { loadRates, price } from './prices.ts'
import { PERSONAS } from './prompts.ts'
import { createAgent, describePlayer, listProviders } from './providers.ts'

// Bun carga solo el .env de la carpeta desde la que se arranca.
const root = path.join(import.meta.dirname, '..')

const PORT = Number(process.env.PORT ?? 4300)
const DIST = path.join(root, 'client', 'dist')
const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' }

const engine = new Engine()
const sockets = new Set<WebSocket>()
const folders = new Set<string>()
let match: Match | null = null

const MAX_GAMES = 50
/** Tiempo para ver el resultado antes de que empiece la siguiente partida de la serie. */
const BREAK_MS = Number(process.env.SERIES_BREAK_MS ?? 10_000)
const ALONE: SeriesInfo = { total: 1, game: 1, score: { w: 0, b: 0, draws: 0 }, next: false }
let series: SeriesInfo = ALONE
let nextGame: ReturnType<typeof setTimeout> | undefined

const broadcast = (message: unknown) => {
  const data = JSON.stringify(message)
  for (const socket of sockets) if (socket.readyState === WebSocket.OPEN) socket.send(data)
}

const text = (value: unknown, max: number, fallback = ''): string => (typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : fallback)
const integer = (value: unknown, max: number): number => Math.min(max, Math.max(0, Math.round(Number(value) || 0)))

function readPlayer(raw: Record<string, unknown> | undefined): PlayerConfig {
  const model = text(raw?.model, 120)
  if (!model) throw new Error('Falta elegir un modelo')
  return {
    provider: text(raw?.provider, 40), model, modelLabel: text(raw?.modelLabel, 60, model),
    effort: text(raw?.effort, 12), persona: text(raw?.persona, 300, 'bocazas'),
  }
}

/** Windows tarda en soltar la carpeta de un proceso recién cerrado: se insiste unos segundos. */
async function removeFolders(dirs: string[]): Promise<void> {
  await Promise.all(dirs.map(async (dir) => {
    for (let attempt = 0; attempt < 20; attempt++) {
      try { rmSync(dir, { recursive: true, force: true }); folders.delete(dir); return } catch { await new Promise((r) => setTimeout(r, 250)) }
    }
  }))
}

/** Restos de un cierre brusco anterior, solo si tienen más de un día. */
function sweepOldFolders(): void {
  for (const name of readdirSync(tmpdir())) {
    if (!/^trash-talk-chess-[A-Za-z0-9]{6}$/.test(name)) continue
    const dir = path.join(tmpdir(), name)
    try { if (Date.now() - statSync(dir).mtimeMs > 86_400_000) rmSync(dir, { recursive: true, force: true }) } catch { /* en uso */ }
  }
}

// Crear y parar partidas va de uno en uno: dos peticiones seguidas dejarían una partida huérfana.
let changes: Promise<unknown> = Promise.resolve()
function exclusive<T>(job: () => Promise<T>): Promise<T> {
  const result = changes.then(job)
  changes = result.catch(() => {})
  return result
}

function readConfig(raw: Record<string, any>): MatchConfig {
  return {
    white: readPlayer(raw.white), black: readPlayer(raw.black), language: raw.language === 'en' ? 'en' : 'es',
    moveSeconds: integer(raw.moveSeconds, 3600), maxMoves: integer(raw.maxMoves, 300),
    games: Math.max(1, integer(raw.games, MAX_GAMES)),
  }
}

function endSeries(): void {
  clearTimeout(nextGame)
  if (!series.next) return
  series = { ...series, next: false }
  broadcast({ kind: 'series', series })
}

/** Guarda el resultado y, si la serie sigue, prepara la siguiente con los colores cambiados. */
function afterMatch(done: Match): void {
  const record = toRecord(done.log)
  if (record) try { save(record, done.log) } catch (error) { console.error('No se pudo guardar la partida:', error) }
  if (match !== done || !series.next) return
  if (!record) return endSeries()
  const { score, total, game } = series
  const won = (color: Color) => score[color] + (record.winner === color ? 1 : 0)
  const following: SeriesInfo = { total, game: game + 1, next: game + 1 < total, score: { w: won('b'), b: won('w'), draws: score.draws + (record.winner ? 0 : 1) } }
  const { white, black } = done.config
  nextGame = setTimeout(() => {
    void exclusive(async () => { if (match === done && series.next) await newMatch({ ...done.config, white: black, black: white }, following) })
      .catch((error) => { console.error('La serie no puede seguir:', error); endSeries() })
  }, BREAK_MS)
}

async function newMatch(config: MatchConfig, turn?: SeriesInfo): Promise<Match> {
  const players = { w: describePlayer(config.white), b: describePlayer(config.black) }
  if (config.games > 1 && [players.w, players.b].some((p) => p.provider === 'external')) throw new Error('Con un agente externo se juega de una en una: cada partida necesita su dirección.')
  await loadRates([players.w, players.b])
  clearTimeout(nextGame)
  const previous = match
  match = null
  await previous?.stop()
  const own: string[] = []
  const isExternal = (color: Color) => players[color].provider === 'external'
  const created: Match = new Match(config, players, {
    isExternal,
    createAgent: (_color, ctx) => createAgent(ctx),
    analyse: (fen) => engine.analyse(fen),
    price,
    mcpUrl: (token) => `http://127.0.0.1:${PORT}/mcp/${token}`,
    makeCwd() {
      const dir = mkdtempSync(path.join(tmpdir(), 'trash-talk-chess-'))
      folders.add(dir)
      own.push(dir)
      return dir
    },
    onEvent(event) { if (match === created) broadcast({ kind: 'event', event }) },
  })
  match = created
  series = turn ?? { ...ALONE, total: config.games, next: config.games > 1 }
  broadcast({ kind: 'reset', invites: invite(created), series })
  void created.run().catch((error) => { console.error('Partida interrumpida:', error); return created.stop() }).then(() => { afterMatch(created); return removeFolders(own) })
  return created
}

const invite = (m: Match) => (['w', 'b'] as const).filter((c) => m.players[c].provider === 'external')
  .map((color) => ({ color, url: `http://127.0.0.1:${PORT}/mcp/${m.tokens[color]}` }))

async function readJson(req: IncomingMessage): Promise<Record<string, any>> {
  let body = ''
  for await (const chunk of req) {
    body += chunk
    if (body.length > 50_000) throw new Error('Petición demasiado grande')
  }
  return body ? JSON.parse(body) : {}
}

const json = (res: ServerResponse, status: number, data: unknown) => {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }).end(JSON.stringify(data))
}

/** El servidor abre procesos: solo atiende a este equipo y a su propia página. */
function trusted(req: IncomingMessage): boolean {
  const local = /^(127\.0\.0\.1|localhost)(:\d+)?$/
  if (!local.test(req.headers.host ?? '')) return false
  const { origin } = req.headers
  return !origin || origin === `http://${req.headers.host}`
}

async function api(req: IncomingMessage, res: ServerResponse, route: string): Promise<void> {
  if (req.method === 'GET' && route === '/api/setup') {
    const personas = Object.entries(PERSONAS).map(([id, p]) => ({ id, label: p.label }))
    return json(res, 200, { providers: await listProviders(), personas })
  }
  if (req.method === 'GET' && route === '/api/history') {
    const records = readAll()
    const played = records.map(({ white: { stats: w, ...white }, black: { stats: b, ...black }, ...game }): PlayedGame => ({ ...game, white, black, replay: hasLog(game.id), cost: { w: w.usage?.cost ?? null, b: b.usage?.cost ?? null } }))
    return json(res, 200, { ...summarise(records), played: played.reverse() })
  }
  if (req.method === 'GET' && route.startsWith('/api/games/')) {
    const log = readLog(route.slice('/api/games/'.length))
    if (!log) return json(res, 404, { error: 'Esta partida no guarda su repetición' })
    res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' }).end(log)
    return
  }
  if (req.method !== 'POST' || !req.headers['content-type']?.startsWith('application/json')) return json(res, 404, { error: 'No existe' })
  const body = await readJson(req)
  if (route === '/api/match') { const m = await exclusive(() => newMatch(readConfig(body))); return json(res, 200, { id: m.id, invites: invite(m) }) }
  if (route === '/api/resume') { match?.resume(); return json(res, 200, {}) }
  if (route === '/api/stop') { await exclusive(async () => { endSeries(); await match?.stop() }); return json(res, 200, {}) }
  json(res, 404, { error: 'No existe' })
}

function serveFile(res: ServerResponse, route: string): void {
  const file = path.normalize(path.join(DIST, route === '/' ? 'index.html' : route))
  if (!file.startsWith(DIST + path.sep) || !existsSync(file) || !path.extname(file)) { res.writeHead(404).end('No encontrado'); return }
  res.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream' }).end(readFileSync(file))
}

const server = createServer((req, res) => {
  if (!trusted(req)) { res.writeHead(403).end(); return }
  let route: string
  try { route = decodeURIComponent(new URL(req.url ?? '/', 'http://localhost').pathname) } catch { res.writeHead(400).end(); return }
  const token = route.startsWith('/mcp/') ? route.slice(5) : ''
  const work = token
    ? (async () => {
        const color = match && (['w', 'b'] as const).find((c) => match!.tokens[c] === token)
        if (!match || !color) return json(res, 404, { error: 'Esta partida ya no existe' })
        await handleMcp(req, res, match, color, match.players[color].provider === 'external')
      })()
    : route.startsWith('/api/') ? api(req, res, route) : Promise.resolve(serveFile(res, route))
  work.catch((error: unknown) => {
    if (!res.headersSent) json(res, 400, { error: error instanceof Error ? error.message : 'Error' })
    else res.end()
  })
})

const wss = new WebSocketServer({ noServer: true })
server.on('upgrade', (req, socket, head) => {
  // Un navegador siempre manda Origin: sin él sería un programa curioseando los planes del rival.
  if (!trusted(req) || !req.headers.origin || req.url !== '/ws') { socket.destroy(); return }
  wss.handleUpgrade(req, socket, head, (ws) => {
    sockets.add(ws)
    ws.on('close', () => sockets.delete(ws))
    ws.on('error', () => sockets.delete(ws))
    ws.send(JSON.stringify({
      kind: 'snapshot', events: match?.log ?? [],
      invites: match ? invite(match) : [], now: match?.now() ?? 0, series,
    }))
  })
})

server.on('error', (error: NodeJS.ErrnoException) => {
  console.error(error.code === 'EADDRINUSE' ? `El puerto ${PORT} está ocupado. Usa otro con PORT=4301.` : error)
  process.exit(1)
})
sweepOldFolders()
server.listen(PORT, '127.0.0.1', () => console.log(`Trash Talk Chess listo en http://127.0.0.1:${PORT}`))

async function shutdown(): Promise<void> {
  clearTimeout(nextGame)
  await match?.stop()
  engine.close()
  await removeFolders([...folders])
  process.exit(0)
}
process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)
