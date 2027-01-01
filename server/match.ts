import { randomBytes } from 'node:crypto'
import { Chess, type Move } from 'chess.js'
import type { Color, EndReason, GameEvent, LoggedEvent, MatchConfig, PlayerInfo, Usage } from '../shared/types.ts'
import type { Agent, AgentContext, ToolResult } from './agents/types.ts'
import { classify, isSacrifice, moveAccuracy, winChance, type Score } from './engine.ts'
import { describeState, revealsIdentity, systemPrompt, TOPICS, type ChatLine } from './prompts.ts'

export const MAX_ILLEGAL = 5
const MAX_SILENT_TURNS = 3
const MAX_EXTRA_CHAT = 2
/** Llamadas que se toleran a quien ya ha movido antes de cortarle la respuesta. */
const MAX_IDLE_CALLS = 2
const LINE_LENGTH = 220
/** Tras el final se espera a que cada proveedor diga lo que gastó en su última respuesta. */
const LAST_USAGE_MS = 8000

export interface MatchDeps {
  createAgent(color: Color, context: AgentContext): Agent
  isExternal(color: Color): boolean
  analyse(fen: string): Promise<Score>
  /** Coste en dólares cuando el proveedor no lo dice; null si no hay tarifa. */
  price(player: PlayerInfo, usage: Omit<Usage, 'cost'>): number | null
  mcpUrl(token: string): string
  makeCwd(color: Color, id: string): string
  onEvent(event: LoggedEvent): void
}

const other = (c: Color): Color => (c === 'w' ? 'b' : 'w')
const clean = (value: unknown): string => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, LINE_LENGTH)
const ok = (text: string): ToolResult => ({ text })
const fail = (text: string): ToolResult => ({ text, isError: true })

export class Match {
  readonly id = `${new Date().toISOString().slice(0, 19).replace(/[-:T]/g, '')}-${randomBytes(2).toString('hex')}`
  readonly tokens: Record<Color, string> = { w: randomBytes(18).toString('base64url'), b: randomBytes(18).toString('base64url') }
  readonly log: LoggedEvent[] = []
  readonly players: Record<Color, PlayerInfo>
  readonly config: MatchConfig
  over = false

  private readonly deps: MatchDeps
  private readonly chess = new Chess()
  private readonly startedAt = Date.now()
  private readonly agents: Partial<Record<Color, Agent>> = {}
  /** Respuesta aún abierta de cada jugador: puede seguir escribiendo tras mover. */
  private readonly busy: Record<Color, Promise<unknown>> = { w: Promise.resolve(), b: Promise.resolve() }
  private readonly chat: ChatLine[] = []
  /** Barajados: cada partida empieza por otros temas. */
  private readonly topics = TOPICS.map((topic) => ({ topic, order: Math.random() })).sort((a, b) => a.order - b.order).map(({ topic }) => topic)
  private readonly watchers = new Set<() => void>()
  private readonly connected: Record<Color, boolean> = { w: false, b: false }
  private thinkBuffer: Record<Color, string> = { w: '', b: '' }
  private thinkTimer: ReturnType<typeof setTimeout> | null = null
  private turnStart = 0
  private pausedMs = 0
  private illegal = 0
  private readonly extraChat: Record<Color, number> = { w: 0, b: 0 }
  private readonly idleCalls: Record<Color, number> = { w: 0, b: 0 }
  /** Momento en que se paró el reloj; null si corre. */
  private frozenAt: number | null = null
  private paused = false
  private accepting = false
  private score: Score = { cp: 20, mate: null, best: null }
  private analysis: Promise<void> = Promise.resolve()
  private ending: Promise<void> = Promise.resolve()
  private readonly usage: Partial<Record<Color, Usage>> = {}
  private hurried = false

  constructor(config: MatchConfig, players: Record<Color, PlayerInfo>, deps: MatchDeps) {
    this.config = config
    this.players = players
    this.deps = deps
  }

  // ---------------------------------------------------------------- partida

  async run(): Promise<void> {
    this.emit({ type: 'start', id: this.id, white: this.players.w, black: this.players.b, config: this.config, fen: this.chess.fen() })
    this.analysis = this.deps.analyse(this.chess.fen()).then((s) => { this.score = s }, () => {})
    await Promise.all([this.prepare('w'), this.prepare('b')])
    while (!this.over) await this.playTurn()
    await this.ending
  }

  private async prepare(color: Color): Promise<void> {
    if (this.deps.isExternal(color)) {
      if (!this.connected[color]) {
        this.emit({ type: 'waiting', color, connected: false })
        await this.until(() => this.connected[color] || this.over)
        if (!this.over) this.emit({ type: 'waiting', color, connected: true })
      }
      return
    }
    while (!this.over) {
      try { return await this.startAgent(color) } catch (error) { await this.pause(color, error); if (!this.over) this.emit({ type: 'resumed' }) }
    }
  }

  private async startAgent(color: Color): Promise<void> {
    this.agents[color]?.close()
    const agent = this.deps.createAgent(color, {
      config: this.players[color],
      cwd: this.deps.makeCwd(color, this.id),
      mcpUrl: this.deps.mcpUrl(this.tokens[color]),
      language: this.config.language,
      systemPrompt: this.systemPrompt(color),
      onThink: (text) => this.think(color, text),
      onUsage: ({ cost, ...tokens }) => this.spend(color, tokens, cost),
      callTool: (name, args) => this.callTool(color, name, args),
    })
    this.agents[color] = agent
    this.busy[color] = Promise.resolve()
    await agent.start()
  }

  systemPrompt(color: Color): string {
    return systemPrompt(color, this.players[color], this.config, this.deps.isExternal(color))
  }

  private async playTurn(): Promise<void> {
    const color = this.chess.turn()
    const ply = this.chess.history().length
    const free = await Promise.race([this.busy[color].then(() => true), this.until(() => this.over, 30_000).then(() => false)])
    if (this.over) return
    this.illegal = 0
    this.extraChat[color] = 0
    this.idleCalls[color] = 0
    this.pausedMs = 0
    this.turnStart = Date.now()
    this.emit({ type: 'turn', color, ply })
    this.accepting = true
    this.notify()
    // Sigue hablando del turno anterior: con una sesión nueva no se mezclan las respuestas.
    if (!free) await this.restart(color, null)

    const limit = this.config.moveSeconds * 1000
    const clock = limit ? setInterval(() => {
      if (this.elapsed() >= limit) void this.finish(other(color), 'time')
    }, 200) : null
    const moved = this.until(() => this.over || this.chess.history().length > ply)

    let silent = 0
    let prompt = `${this.state(color)}\n\nChoose your move and call make_move.`
    while (!this.over && this.chess.history().length === ply) {
      if (this.deps.isExternal(color)) { await moved; break }
      let failure: unknown = null
      const reply = this.agents[color]!.turn(prompt).catch((error: unknown) => { failure = error ?? new Error('Fallo desconocido') })
      this.busy[color] = reply
      await Promise.race([reply, moved])
      if (this.over || this.chess.history().length > ply) break
      if (failure) {
        await this.restart(color, failure)
        prompt = `${this.state(color)}\n\nChoose your move and call make_move.`
        continue
      }
      if (++silent >= MAX_SILENT_TURNS) { await this.finish(other(color), 'silence'); break }
      prompt = `You have not moved yet. ${this.state(color)}\n\nCall the make_move tool now.`
    }
    if (clock) clearInterval(clock)
  }

  /** Abre una sesión nueva con el reloj parado; si hubo un fallo, antes espera a que se pida reintentar. */
  private async restart(color: Color, failure: unknown): Promise<void> {
    this.frozenAt = Date.now()
    const ply = this.chess.history().length
    while (!this.over) {
      const paused = failure !== null
      if (paused) await this.pause(color, failure)
      if (this.over) return
      // La sesión que falló aún llegó a mover: no hay nada que reintentar.
      if (this.chess.history().length > ply) { this.emit({ type: 'resumed' }); break }
      failure = null
      await this.startAgent(color).catch((error: unknown) => { failure = error ?? new Error('Fallo desconocido') })
      if (this.over) return
      if (paused) this.emit({ type: 'resumed' })
      if (failure === null) break
    }
    this.pausedMs += Date.now() - this.frozenAt
    this.frozenAt = null
  }

  private elapsed(): number { return (this.frozenAt ?? Date.now()) - this.turnStart - this.pausedMs }

  private state(color: Color): string {
    const left = this.config.moveSeconds && this.chess.turn() === color
      ? Math.max(0, Math.round(this.config.moveSeconds - this.elapsed() / 1000)) : null
    return describeState(this.chess, color, this.chat, left, this.topics[this.chess.history().length % this.topics.length])
  }

  // ----------------------------------------------------------- herramientas

  async callTool(color: Color, name: string, args: Record<string, unknown>): Promise<ToolResult> {
    this.connect(color)
    if (name === 'wait_for_turn') return this.waitForTurn(color)
    if ((this.over || !this.accepting || this.chess.turn() !== color) && ++this.idleCalls[color] > MAX_IDLE_CALLS) this.agents[color]?.interrupt?.()
    if (name === 'get_state') return ok(this.over ? 'The game is over.' : this.state(color))
    if (this.over) return fail('The game is over.')
    if (name === 'make_move') return this.move(color, args)
    if (name === 'say') return this.say(color, args)
    if (name === 'resign') {
      if (!this.accepting || this.chess.turn() !== color) return fail('You can only resign on your turn.')
      void this.finish(other(color), 'resign', this.reveals(clean(args.last_words)) ? '' : clean(args.last_words))
      return ok('You resigned. The game is over.')
    }
    return fail(`Unknown tool: ${name}`)
  }

  connect(color: Color): void {
    if (this.connected[color]) return
    this.connected[color] = true
    this.notify()
  }

  private async waitForTurn(color: Color): Promise<ToolResult> {
    await this.until(() => this.over || (this.accepting && this.chess.turn() === color), 45_000)
    if (this.over) return ok('The game is over. Stop calling tools.')
    if (!this.accepting || this.chess.turn() !== color) return ok('Still waiting for your opponent. Call wait_for_turn again.')
    return ok(this.state(color))
  }

  private say(color: Color, args: Record<string, unknown>): ToolResult {
    const text = clean(args.text)
    if (!text) return fail('Empty message.')
    if (this.reveals(text)) return fail('Not delivered: never mention who or what the players are.')
    if (++this.extraChat[color] > MAX_EXTRA_CHAT) return fail('Enough talking. Make your move.')
    this.chat.push({ color, text })
    this.emit({ type: 'chat', color, text })
    return ok('Said.')
  }

  /** La frase se retiene entera: ni llega al rival ni sale en pantalla. */
  private reveals(text: string): boolean {
    return revealsIdentity(text, [this.players.w, this.players.b].filter((p) => p.provider !== 'sparring' && p.provider !== 'external').flatMap((p) => [p.modelLabel, p.model]))
  }

  private move(color: Color, args: Record<string, unknown>): ToolResult {
    if (!this.accepting || this.chess.turn() !== color) return fail('It is not your turn. Stop and wait.')
    const attempt = clean(args.move).slice(0, 24)
    const fenBefore = this.chess.fen()
    let move: Move
    try {
      move = this.chess.move(attempt.replace(/^0-0-0/, 'O-O-O').replace(/^0-0/, 'O-O'))
      // chess.js admite la jugada nula («--»): aquí sería pasar turno.
      if (move.san === '--') { this.chess.undo(); throw new Error('Jugada nula') }
    } catch {
      this.illegal++
      this.emit({ type: 'illegal', color, attempt: attempt || '—', count: this.illegal, max: MAX_ILLEGAL })
      if (this.illegal >= MAX_ILLEGAL) {
        void this.finish(other(color), 'illegal')
        return fail('Fifth illegal move. You lose the game.')
      }
      return fail(`"${attempt}" is illegal (${this.illegal}/${MAX_ILLEGAL}). Legal moves: ${this.chess.moves().join(' ')}`)
    }
    this.accepting = false
    this.flushThink()
    const line = clean(args.say)
    const say = this.reveals(line) ? '' : line
    if (say) this.chat.push({ color, text: say })
    const ply = this.chess.history().length
    this.emit({
      type: 'move', color, ply, san: move.san, from: move.from, to: move.to, piece: move.piece,
      captured: move.captured, promotion: move.promotion,
      capturedSquare: move.captured ? (move.isEnPassant() ? move.to[0]! + move.from[1]! : move.to) : undefined,
      castle: move.isKingsideCastle() ? 'k' : move.isQueensideCastle() ? 'q' : undefined,
      fen: this.chess.fen(), check: this.chess.isCheck(), mate: this.chess.isCheckmate(),
      thought: clean(args.thought), say, ms: this.elapsed(),
    })
    this.review(move, fenBefore, ply)
    this.checkEnd(color)
    this.notify()
    return ok(`Played ${move.san}. Your turn is finished; do not write anything else.`)
  }

  private review(move: Move, fenBefore: string, ply: number): void {
    const fen = this.chess.fen()
    this.analysis = this.analysis.then(async () => {
      try {
        const before = this.score
        const after = await this.deps.analyse(fen)
        this.score = after
        const best = before.best ? new Chess(fenBefore).move(before.best).san : null
        const quality = before.best
          ? classify(before, after, move.color, best === move.san, isSacrifice(fen, move.to, move.promotion ?? move.piece, move.captured))
          : null
        const accuracy = before.best ? Math.round(moveAccuracy(before, after, move.color) * 10) / 10 : null
        this.emit({ type: 'eval', ply, cp: after.cp, mate: after.mate, win: Math.round(winChance(after.cp) * 10) / 10, quality, best, accuracy })
      } catch { /* Sin análisis la partida sigue; solo falta la barra. */ }
    })
  }

  private checkEnd(mover: Color): void {
    const c = this.chess
    if (c.isCheckmate()) void this.finish(mover, 'checkmate')
    else if (c.isStalemate()) void this.finish(null, 'stalemate')
    else if (c.isInsufficientMaterial()) void this.finish(null, 'material')
    else if (c.isThreefoldRepetition()) void this.finish(null, 'repetition')
    else if (c.isDrawByFiftyMoves()) void this.finish(null, 'fifty')
    else if (this.config.maxMoves && c.history().length >= this.config.maxMoves * 2) void this.finish(() => (Math.abs(this.score.cp) < 150 ? null : this.score.cp > 0 ? 'w' : 'b'), 'judges')
  }

  // ------------------------------------------------------------- final y pausa

  stop(): Promise<void> {
    this.hurried = true
    this.notify()
    return this.finish(null, 'stopped')
  }

  /** `winner` puede ser una función cuando depende del último análisis. */
  private finish(winner: Color | null | (() => Color | null), reason: EndReason, lastWords?: string): Promise<void> {
    if (this.over) return this.ending
    this.over = true
    this.accepting = false
    this.flushThink()
    this.ending = (async () => {
      let timer: ReturnType<typeof setTimeout> | undefined
      await Promise.race([this.analysis, new Promise((r) => { timer = setTimeout(r, 4000) })])
      clearTimeout(timer)
      this.emit({ type: 'end', winner: typeof winner === 'function' ? winner() : winner, reason, lastWords: lastWords || undefined })
      // A quien no llegó a mover se le corta: seguiría gastando sin jugar.
      const cut = reason === 'time' || reason === 'stopped' ? this.chess.turn() : null
      if (cut) this.agents[cut]?.close()
      const last = Promise.all((['w', 'b'] as const).filter((c) => c !== cut).map((c) => this.busy[c]))
      if (reason !== 'stopped') await Promise.race([last, this.until(() => this.hurried, LAST_USAGE_MS)])
      for (const agent of Object.values(this.agents)) agent.close()
    })()
    this.notify()
    return this.ending
  }

  private async pause(color: Color, error: unknown): Promise<void> {
    if (this.over) return
    this.paused = true
    this.emit({ type: 'paused', color, message: (error instanceof Error ? error.message : String(error)).slice(0, 400) })
    const ply = this.chess.history().length
    await this.until(() => this.over || !this.paused || this.chess.history().length > ply)
    this.paused = false
  }

  resume(): void { this.paused = false; this.notify() }

  // ------------------------------------------------------------------ sucesos

  /** Hora del árbitro, en la misma escala que `t` en los sucesos. */
  now(): number { return Date.now() - this.startedAt }

  private emit(event: GameEvent): void {
    const logged: LoggedEvent = { ...event, t: this.now() }
    this.log.push(logged)
    this.deps.onEvent(logged)
  }

  private spend(color: Color, tokens: Omit<Usage, 'cost'>, reported?: number): void {
    const cost = reported ?? this.deps.price(this.players[color], tokens)
    const total = this.usage[color] ?? { input: 0, cacheRead: 0, cacheWrite: 0, output: 0, reasoning: 0, cost: 0 }
    this.usage[color] = {
      input: total.input + tokens.input, cacheRead: total.cacheRead + tokens.cacheRead, cacheWrite: total.cacheWrite + tokens.cacheWrite,
      output: total.output + tokens.output, reasoning: total.reasoning + tokens.reasoning,
      cost: total.cost === null || cost === null ? null : total.cost + cost,
    }
    this.emit({ type: 'usage', color, usage: this.usage[color] })
  }

  private think(color: Color, text: string): void {
    if (this.over || !this.accepting || this.chess.turn() !== color) return
    this.thinkBuffer[color] += text
    this.thinkTimer ??= setTimeout(() => this.flushThink(), 200)
  }

  private flushThink(): void {
    if (this.thinkTimer) clearTimeout(this.thinkTimer)
    this.thinkTimer = null
    for (const color of ['w', 'b'] as const) {
      const text = this.thinkBuffer[color]
      this.thinkBuffer[color] = ''
      if (text.trim()) this.emit({ type: 'think', color, text })
    }
  }

  private notify(): void { for (const watcher of [...this.watchers]) watcher() }

  /** Espera a que se cumpla una condición, revisándola en cada cambio de la partida. */
  private until(condition: () => boolean, timeout?: number): Promise<void> {
    if (condition()) return Promise.resolve()
    return new Promise((resolve) => {
      const done = () => { clearTimeout(timer); this.watchers.delete(check); resolve() }
      const check = () => { if (condition()) done() }
      const timer = timeout ? setTimeout(done, timeout) : undefined
      this.watchers.add(check)
    })
  }
}
