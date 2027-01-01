import type { PublicStats } from '../../../shared/publicStats.ts'
import { share, spectator } from './share.ts'
import { switchLanguage } from './locale.ts'
import { tr } from './locale.ts'
import { silence, speak, voiceButton } from './voice.ts'
import { makeTape } from '../../../shared/replay.ts'
import type { Color, LoggedEvent, MatchConfig, PlayerInfo, SeriesInfo } from '../../../shared/types.ts'
import type { Board, CreateBoard } from '../board/types.ts'
import { resolveAccents } from './color.ts'
import { fill, h, post, reducedMotion, sleep } from './dom.ts'
import { downloadLog, watch } from './games.ts'
import { effortIcon } from './effort.ts'
import { openHistory } from './history.ts'
import { fitName } from './fit.ts'
import { createFlatBoard } from './flat-board.ts'
import { EventQueue } from './queue.ts'
import { Replay } from './replay.ts'
import { sound, soundButton } from './audio.ts'
import { eventSound } from './sound.ts'
import { begin, byValue, material, reduce, type MatchState } from './state.ts'
import { dollars, jointCost, duration, percent } from './numbers.ts'
import { meter, openStats } from './stats.ts'
import type { Territory } from './territory.ts'
import { effortLabel } from './labels.ts'
import { clock, endReason, figure, figurine, other, posterName, QUALITY, SIDE, spoken } from './texts.ts'

export interface Invite { color: Color; url: string }
type Start = Extract<LoggedEvent, { type: 'start' }>

const COLORS = ['w', 'b'] as const
const INTRO_MS = 2400
const INTRO_STILL_MS = 950
const STRIP_MS = 1150
const VICTORY_MS = 3400
const SLIPS = 70
/** A partir de aquí la frase no cabe en grande y se pinta con letra menor. */
const LONG = 95
/** Ninguna animación puede dejar la partida parada en pantalla. */
const ANIMATION_LIMIT = 5000

const limited = (work: Promise<unknown>) => Promise.race([work, sleep(ANIMATION_LIMIT)])

export class MatchView {
  readonly root: HTMLElement
  private readonly territory: Territory
  private readonly createBoard: CreateBoard
  private readonly onNew: () => void
  private readonly queue = new EventQueue((event, hurry) => this.play(event, hurry))
  private board: Board | null = null
  private state: MatchState | null = null
  private invites: Invite[] = []
  private series: SeriesInfo | null = null
  private stats: { refresh(): void } | null = null
  /** Hora local en la que empezó la partida según el árbitro. */
  private origin = 0
  /** Instante en que está parado el reloj de una repetición. */
  private heldAt: number | null = null
  private log: LoggedEvent[] = []
  private finalStats?: MatchState
  private player: Replay | null = null
  private leave: () => void = () => {}
  private view: 'cinema' | 'top' = 'cinema'
  private readingChat = false
  private stopArmed = 0

  private readonly el = {
    rival: { w: h('header', { class: 'rival rival-w' }), b: h('header', { class: 'rival rival-b' }) },
    name: { w: h('h1', { class: 'rival-name' }), b: h('h1', { class: 'rival-name' }) },
    status: { w: h('div', { class: 'status status-w' }), b: h('div', { class: 'status status-b' }) },
    time: { w: h('span', { class: 'time-value' }), b: h('span', { class: 'time-value' }) },
    timeLabel: { w: h('span', { class: 'time-label' }), b: h('span', { class: 'time-label' }) },
    timeLimit: { w: h('span', { class: 'time-label' }), b: h('span', { class: 'time-label' }) },
    timeBar: { w: h('span', { class: 'time-bar' }), b: h('span', { class: 'time-bar' }) },
    taken: { w: h('p', { class: 'taken' }), b: h('p', { class: 'taken' }) },
    meter: { w: h('dl', { class: 'meter' }), b: h('dl', { class: 'meter' }) },
    mind: { w: h('section', { class: 'mind mind-w' }), b: h('section', { class: 'mind mind-b' }) },
    win: { w: h('span', { class: 'odds-w' }), b: h('span', { class: 'odds-b' }) },
    oddsNote: h('p', { class: 'odds-note' }),
    seriesNote: h('p', { class: 'odds-series', hidden: true }),
    board: h('div', { class: 'board' }),
    chat: h('ol', { class: 'chat', role: 'log', 'aria-label': tr('Conversación entre las dos IA', 'Conversation between the two AIs'), tabindex: '0' }),
    sheet: h('div', { class: 'sheet' }),
    fx: h('div', { class: 'fx', 'aria-hidden': 'true' }),
    moves: h('ol', { class: 'moves', 'aria-label': tr('Jugadas', 'Moves'), tabindex: '0' }),
    controls: h('div', { class: 'controls' }),
    dataButton: h('button', { type: 'button', class: 'control', 'data-stats': true, onclick: () => this.openData() }, tr('Datos', 'Stats')),
    voice: voiceButton(),
    soundButton: soundButton('control'),
    cost: h('div', { class: 'result-cost' }),
    viewButton: h('button', { type: 'button', class: 'control', onclick: () => this.toggleView() }),
    stopButton: h('button', { type: 'button', class: 'control', onclick: () => this.stop() }),
    news: h('p', { class: 'hidden-text', role: 'status' }),
  }

  constructor(territory: Territory, createBoard: CreateBoard, onNew: () => void) {
    this.territory = territory
    this.createBoard = createBoard
    this.onNew = onNew
    const { el } = this
    for (const c of COLORS) fill(el.status[c], h('div', { class: 'time' }, el.timeLabel[c], el.time[c], el.timeLimit[c], el.timeBar[c]), el.meter[c], el.taken[c])
    this.root = h('main', { class: 'match' },
      el.rival.w,
      h('div', { class: 'odds' }, h('p', { class: 'odds-figures' }, el.win.w, el.win.b), el.oddsNote, el.seriesNote),
      el.rival.b, el.status.w, el.board, el.status.b, el.mind.w, el.mind.b,
      h('section', { class: 'band' }, el.chat, el.sheet, el.fx),
      h('footer', { class: 'tape' }, el.moves, el.controls),
      el.news)
    new ResizeObserver(() => this.fitNames()).observe(this.root)
    new ResizeObserver(() => { this.el.moves.scrollLeft = this.el.moves.scrollWidth }).observe(this.el.moves)
    setInterval(() => this.tick(), 250)
    fill(el.controls, el.voice, el.soundButton, el.dataButton, el.viewButton, el.stopButton)
    this.paintControls()
  }

  // --------------------------------------------------------------- entrada

  get active(): boolean { return this.state !== null }

  get replaying(): boolean { return this.player !== null }

  /** Vuelve a pasar una partida acabada, con el mismo aspecto que en directo. */
  replay(events: LoggedEvent[], leave: () => void, totals?: PublicStats): void {
    const tape = makeTape(events)
    if (!tape) return
    this.player?.close()
    this.clear()
    this.log = [...events]
    this.leave = leave
    const first = events[0]
    this.finalStats = undefined
    if (totals && first?.type === 'start') {
      const complete = begin(first)
      for (const event of events.slice(1)) reduce(complete, event)
      for (const c of COLORS) {
        Object.assign(complete.tally[c], totals[c])
        complete.players[c].billing = totals[c].billing
      }
      this.finalStats = complete
      document.body.dataset.totals = ''
      if (!events.some(e => e.type === 'chat' || (e.type === 'move' && e.say))) {
        document.body.dataset.noChat = ''
        this.el.voice.hidden = true
      }
      this.el.dataButton.textContent = tr('Estadísticas', 'Stats')
    }
    const player = this.player = new Replay({
      load: (part) => this.show(part, part.at(-1)?.t ?? 0),
      push: (event) => { this.origin = Date.now() - event.t; this.queue.push(event) },
      settled: () => this.queue.idle(),
      hold: (on) => this.hold(on),
    }, tape)
    this.root.dataset.replay = ''
    fill(this.el.controls, ...player.controls, this.el.voice, this.el.soundButton, this.el.dataButton, this.el.viewButton,
      spectator ? h('button', { class: 'control', onclick: switchLanguage }, tr('EN', 'ES')) : h('button', { type: 'button', class: 'control', onclick: () => this.exitReplay() }, tr('Salir', 'Exit')))
    player.start()
  }

  /** Partida que se está repitiendo. */
  get replayed(): string | null { const first = this.log[0]; return this.player && first?.type === 'start' ? first.id : null }

  /** El consumo de la última respuesta puede llegar con la repetición ya abierta. */
  late(event: LoggedEvent): void {
    this.log.push(event)
    this.player?.append(event)
  }

  exitReplay(): void {
    this.player?.close()
    this.player = null
    delete this.root.dataset.replay
    fill(this.el.controls, this.el.voice, this.el.soundButton, this.el.dataButton, this.el.viewButton, this.el.stopButton)
    this.leave()
  }

  private hold(on: boolean): void {
    if (on) silence()
    if (on) this.heldAt ??= Date.now() - this.origin
    else if (this.heldAt !== null) { this.origin = Date.now() - this.heldAt; this.heldAt = null }
  }

  private openData(): void {
    if (this.state) this.stats = openStats(this.finalStats ?? this.state, () => downloadLog(this.log))
  }

  clear(): void {
    silence()
    this.queue.clear()
    this.state = null
    this.invites = []
    this.series = null
    for (const poster of this.root.querySelectorAll('.intro, .victory')) poster.remove()
    fill(this.el.fx)
  }

  setInvites(invites: Invite[]): void {
    this.invites = invites
    if (this.state) this.paintSheet()
  }

  setSeries(series: SeriesInfo): void {
    this.series = series
    if (this.state) { this.paintSeries(); this.paintControls(); this.paintSheet() }
  }

  /** Recompone la partida de golpe a partir del registro. */
  load(events: LoggedEvent[], invites: Invite[], now: number, series: SeriesInfo): void {
    this.log = [...events]
    this.show(events, now, invites, series)
  }

  private show(events: LoggedEvent[], now: number, invites: Invite[] = [], series: SeriesInfo | null = null): void {
    this.clear()
    this.invites = invites
    this.series = series
    const start = events.find((e): e is Start => e.type === 'start')
    if (!start) return
    const state = this.open(start)
    sound.music(events.some((e) => e.type === 'end') ? 'menu' : 'match')
    this.origin = Date.now() - now
    if (this.heldAt !== null) this.heldAt = now
    for (const event of events) if (event !== start) reduce(state, event)
    sound.tension(Math.abs(state.win - 50) / 50)
    this.paintAll()
    if (state.end) this.territory.conquer(state.end.winner, true)
    else this.territory.setWin(state.win, true)
    this.territory.setThinking(state.active)
    this.ready().setPosition(state.fen, state.last ?? undefined)
    this.board!.setThinking(state.active)
    if (state.end) void this.board!.finish(state.end.winner, state.end.reason)
  }

  push(event: LoggedEvent): void {
    if (event.type === 'start') { this.origin = Date.now() - event.t; this.log = [] }
    else this.origin = Math.min(this.origin, Date.now() - event.t)
    this.log.push(event)
    this.queue.push(event)
  }

  // --------------------------------------------------------------- sucesos

  private async play(event: LoggedEvent, hurry: boolean): Promise<void> {
    if (event.type === 'start') return this.present(event)
    const state = this.state
    if (!state) return
    const before = state.chat.length
    reduce(state, event)
    const effect = eventSound(event)
    // El golpe de una jugada espera a que la pieza caiga.
    if (effect && !hurry && event.type !== 'move') sound.play(effect)
    if (event.type === 'move' || event.type === 'eval' || event.type === 'illegal' || event.type === 'usage' || event.type === 'end') { this.paintMeters(); this.stats?.refresh() }
    if (state.chat.length !== before) {
      const line = state.chat.at(-1)!
      if (!hurry && sound.on) speak(line, state.players[line.color], state.config.language)
      if (spectator) this.paintMind(line.color)
      this.paintChat(true)
      if (!hurry && event.type === 'move') sound.play('chat')
    }

    switch (event.type) {
      case 'waiting': this.paintSheet(); this.paintMind(event.color); break
      case 'turn':
        this.territory.setThinking(event.color)
        this.board!.setThinking(event.color)
        this.paintTurn()
        this.paintMind(event.color)
        break
      case 'think': this.paintThink(event.color); break
      case 'move': {
        this.territory.setThinking(null)
        this.board!.setThinking(null)
        this.paintMind(event.color)
        this.paintTurn()
        if (hurry) this.board!.setPosition(event.fen, event)
        else {
          await limited(this.board!.playMove(event, () => { if (effect && this.state === state) sound.play(effect) }))
          if (this.state !== state) return
          this.territory.punch(event.color, event.captured ? 2.6 : 1.2, 1 - (Number(event.to[1]) - 0.5) / 8)
        }
        this.paintMoves(true)
        this.paintTaken()
        this.el.news.textContent = `${posterName(state.players[event.color].modelLabel)}: ${spoken(event.san)}`
        if (hurry) break
        if (event.mate || event.check) sound.play(event.mate ? 'mate' : 'check')
        if (event.mate) this.strip('mate', tr('Jaque mate', 'Checkmate'), '', event.color)
        else if (event.check) this.strip('check', tr('Jaque', 'Check'), tr(`${posterName(state.players[event.color].modelLabel)} amenaza al rey`, `${posterName(state.players[event.color].modelLabel)} threatens the king`), event.color)
        break
      }
      case 'eval': {
        this.territory.setWin(state.win)
        sound.tension(Math.abs(state.win - 50) / 50)
        this.paintOdds()
        const played = state.moves.find((m) => m.move.ply === event.ply)
        this.paintMoves()
        if (hurry || !played || !event.quality) break
        this.board!.showQuality(event.quality, played.move.to)
        const { color, san } = played.move
        if (event.quality === 'blunder') this.strip('blunder', tr('Pifia', 'Blunder'), event.best ? [figurine(san, color), tr('. Lo bueno era ', '. Best move was '), figurine(event.best, color)] : [figurine(san, color)], color)
        if (event.quality === 'brilliant') this.strip('brilliant', tr('Brillante', 'Brilliant'), [figurine(san, color)], color)
        break
      }
      case 'illegal':
        this.paintMind(event.color)
        if (!hurry) {
          this.board!.showIllegal(event.color)
          this.strip('illegal', tr('Ilegal', 'Illegal'), tr(`Intentó ${event.attempt}. Van ${event.count} de ${event.max}`, `Tried ${event.attempt}. Attempt ${event.count} of ${event.max}`), event.color)
        }
        break
      case 'paused': case 'resumed':
        this.paintSheet()
        this.paintTurn()
        for (const c of COLORS) this.paintMind(c)
        break
      case 'end':
        this.territory.setThinking(null)
        this.board!.setThinking(null)
        this.territory.conquer(event.winner)
        sound.music(null)
        this.paintTurn()
        this.paintOdds()
        this.paintControls()
        for (const c of COLORS) this.paintMind(c)
        this.paintSeries()
        // El rey tarda un momento en caer.
        if (event.winner) sound.play('fall', 0.7)
        await limited(this.board!.finish(event.winner, event.reason))
        if (event.winner && this.state === state) await this.celebrate(state, event.winner)
        if (this.state === state) { this.paintSheet(); sound.music('menu') }
        break
    }
  }

  private open(start: Start): MatchState {
    this.state = begin(start)
    this.readingChat = false
    this.stopArmed = 0
    const accents = resolveAccents(start.white.accent, start.black.accent)
    this.territory.setAccents(accents)
    this.board?.setAccents(accents)
    return this.state
  }

  /** Abrir la escena congela la pantalla un instante: se hace con el cartel ya quieto. */
  private ready(): Board {
    if (!this.board) {
      const { w, b } = this.state!.players
      const accents = resolveAccents(w.accent, b.accent)
      const options = { container: this.el.board, accents, reducedMotion: reducedMotion.matches }
      try { this.board = this.createBoard(options) } catch (error) {
        console.warn('Sin escena 3D, se usa el tablero plano:', error)
        fill(this.el.board)
        this.board = createFlatBoard(options)
      }
      this.board.setView(this.view)
    }
    return this.board
  }

  /** Cartel de presentación, uno a cada lado, antes de enseñar el tablero. */
  private async present(start: Start): Promise<void> {
    const state = this.open(start)
    sound.music('match')
    sound.tension(0)
    this.territory.setWin(50)
    this.paintAll()
    const side = (color: Color, player: PlayerInfo) => h('div', { class: `intro-side intro-${color}` },
      h('p', { class: 'intro-color' }, SIDE[color]),
      h('p', { class: 'intro-name' }),
      h('p', { class: 'intro-tags' }, h('span', { class: `tag tag-${color}` }, player.company), effortIcon(player.effort), player.effort && h('span', {}, tr(`Esfuerzo ${effortLabel(player.effort).toLowerCase()}`, `Effort ${effortLabel(player.effort).toLowerCase()}`))))
    const intro = h('div', { class: 'intro' }, side('w', start.white), h('p', { class: 'intro-versus', 'aria-hidden': 'true' }, tr('contra', 'vs')), side('b', start.black))
    this.root.append(intro)
    sound.play('bell')
    intro.querySelectorAll<HTMLElement>('.intro-name').forEach((el, i) => fitName(el, posterName((i ? start.black : start.white).modelLabel), { width: el.clientWidth, height: el.clientHeight }))
    this.territory.punch('w', 1.8, 0.3)
    this.territory.punch('b', 1.8, 0.7)
    await sleep(INTRO_STILL_MS)
    if (this.state !== state) return
    this.ready().setPosition(start.fen)
    await sleep(INTRO_MS - INTRO_STILL_MS)
    intro.classList.add('leaving')
    void sleep(reducedMotion.matches ? 0 : 450).then(() => intro.remove())
    if (this.state === state) await limited(this.ready().intro())
  }

  /** Cartel del ganador a pantalla completa. Se salta con un clic o con Escape. */
  private async celebrate(state: MatchState, winner: Color): Promise<void> {
    const { company, modelLabel } = state.players[winner]
    const name = h('p', { class: 'victory-name' })
    const between = (min: number, max: number) => min + Math.random() * (max - min)
    const slips = Array.from({ length: SLIPS }, (_, i) => h('i', { class: `slip slip-${i % 3}`, style: `--x:${between(0, 100).toFixed(1)}%;--size:${between(8, 20).toFixed(0)}px;--fall:${between(1.7, 3.2).toFixed(2)}s;--late:${between(0.35, 1.3).toFixed(2)}s;--drift:${between(-14, 14).toFixed(1)}vw;--turn:${between(-900, 900).toFixed(0)}deg` }))
    let skip = () => {}
    const skipped = new Promise<void>((resolve) => { skip = resolve })
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape' && !document.querySelector('dialog[open]')) skip() }
    const poster = h('div', { class: `victory victory-${winner}`, 'aria-hidden': 'true', onclick: () => skip() },
      h('div', { class: 'victory-rays' }), h('div', { class: 'victory-slips' }, ...slips),
      h('p', { class: 'victory-word' }, tr('Gana', 'Wins')), name, h('p', { class: `tag tag-${winner}` }, company, effortIcon(state.players[winner].effort)))
    this.root.append(poster)
    fitName(name, posterName(modelLabel), { width: name.clientWidth, height: name.clientHeight })
    addEventListener('keydown', onKey)
    sound.play('win')
    await Promise.race([sleep(VICTORY_MS), skipped])
    removeEventListener('keydown', onKey)
    poster.classList.add('leaving')
    void sleep(reducedMotion.matches ? 0 : 400).then(() => poster.remove())
  }

  /** Cinta de impacto: cruza la conversación, nunca el tablero. */
  private strip(kind: 'check' | 'mate' | 'blunder' | 'brilliant' | 'illegal', word: string, detail: string | (Node | string)[], color: Color): void {
    const strip = h('div', { class: `strip strip-${kind} strip-from-${color}` },
      h('p', { class: 'strip-word' }, ...[...word].map((letter, i) => h('span', { style: `--i:${i}` }, letter === ' ' ? '\u00a0' : letter))),
      detail.length > 0 && h('p', { class: 'strip-detail' }, ...(typeof detail === 'string' ? [detail] : detail)))
    fill(this.el.fx, strip)
    this.el.news.textContent = `${word} ${typeof detail === 'string' ? detail : ''}`
    if (kind !== 'illegal') this.territory.punch(kind === 'blunder' ? other(color) : color, 3.4)
    void sleep(STRIP_MS).then(() => strip.remove())
  }

  // ---------------------------------------------------------------- pintado

  private paintAll(): void {
    const { players } = this.state!
    for (const c of COLORS) {
      const p = players[c]
      fill(this.el.rival[c], h('p', { class: 'rival-tags' }, h('span', { class: `tag tag-${c}` }, p.company), effortIcon(p.effort), p.effort && h('span', { class: 'rival-effort' }, tr(`Esfuerzo ${effortLabel(p.effort).toLowerCase()}`, `Effort ${effortLabel(p.effort).toLowerCase()}`))), this.el.name[c])
      this.el.rival[c].setAttribute('aria-label', `${SIDE[c]}: ${p.modelLabel}`)
      this.el.rival[c].title = p.modelLabel
      this.paintMind(c)
    }
    this.fitNames()
    this.paintMeters()
    this.paintSeries()
    this.paintOdds()
    this.paintTurn()
    this.paintTaken()
    this.paintMoves(true)
    this.paintControls()
    this.paintSheet()
    this.paintChat(false)
  }

  private fitNames(): void {
    if (!this.state || !this.root.isConnected) return
    for (const c of COLORS) {
      const el = this.el.name[c]
      fitName(el, posterName(this.state.players[c].modelLabel), { width: el.clientWidth, height: el.clientHeight })
    }
  }

  private paintOdds(): void {
    const { win, mate, last, config, end } = this.state!
    const white = !end || end.reason === 'stopped' ? Math.round(win) : end.winner === null ? 50 : end.winner === 'w' ? 100 : 0
    this.el.win.w.textContent = `${white}%`
    this.el.win.b.textContent = `${100 - white}%`
    this.el.win.w.setAttribute('aria-label', tr(`Blancas, ${white} por ciento de ganar`, `White, ${white} percent chance of winning`))
    this.el.win.b.setAttribute('aria-label', tr(`Negras, ${100 - white} por ciento de ganar`, `Black, ${100 - white} percent chance of winning`))
    const move = !last ? 1 : end ? Math.ceil(last.ply / 2) : Math.floor(last.ply / 2) + 1
    fill(this.el.oddsNote, h('span', {}, end ? 'Final' : mate ? tr(`Mate en ${Math.abs(mate)}`, `Mate in ${Math.abs(mate)}`) : tr('Opciones de ganar', 'Win probability')), h('span', {}, `${tr('Jugada ', 'Move ')}${move}${config.maxMoves ? tr(` de ${config.maxMoves}`, ` of ${config.maxMoves}`) : ''}`))
  }

  private paintMeters(): void {
    for (const c of COLORS) fill(this.el.meter[c], ...meter(this.finalStats ?? this.state!, c))
    // El consumo de la última respuesta llega con el resultado ya en pantalla.
    const { players, tally } = this.finalStats ?? this.state!
    const costs = COLORS.map((c) => tally[c].usage?.cost ?? null)
    fill(this.el.cost, h('p', { class: 'result-total' }, h('span', {}, tr('Coste de la partida', 'Game cost')), h('strong', {}, jointCost(costs))),
      ...(costs.some((c) => c !== null) ? COLORS.map((c, i) => h('p', { class: `say-${c}` }, h('span', {}, posterName(players[c].modelLabel), effortIcon(players[c].effort)), h('strong', {}, dollars(costs[i]!)))) : []))
  }

  /** Marcador con la partida en curso ya sumada, para no adelantar el resultado a la animación. */
  private score(): SeriesInfo['score'] | null {
    if (!this.series || this.series.total < 2) return null
    const { end } = this.state!
    const score = { ...this.series.score }
    if (end && end.reason !== 'stopped') score[end.winner ?? 'draws']++
    return score
  }

  private paintSeries(): void {
    const score = this.score()
    this.el.seriesNote.hidden = !score && !this.player
    if (this.player) fill(this.el.seriesNote, tr('Repetición', 'Replay'))
    if (!score) return
    const draws = score.draws ? tr(` (${score.draws} en tablas)`, ` (${score.draws} drawn)`) : ''
    fill(this.el.seriesNote, tr(`Partida ${this.series!.game}/${this.series!.total}: `, `Game ${this.series!.game}/${this.series!.total}: `), h('span', { class: 'odds-w' }, score.w), tr(' a ', ' to '), h('span', { class: 'odds-b' }, score.b), draws)
  }

  private paintTurn(): void {
    for (const c of COLORS) {
      const on = this.state!.active === c
      this.el.status[c].toggleAttribute('data-active', on)
      this.el.mind[c].toggleAttribute('data-active', on && !this.state!.paused)
    }
    this.tick()
  }

  private tick(): void {
    const state = this.state
    if (!state || !this.root.isConnected) return
    const limit = state.config.moveSeconds * 1000
    for (const c of COLORS) {
      const on = state.active === c
      const spent = on ? (state.paused ? state.paused.at : this.heldAt ?? Date.now() - this.origin) - state.turnAt : state.spent[c]
      this.el.timeLabel[c].textContent = on ? (state.paused ? tr('En pausa', 'Paused') : tr('Piensa', 'Thinking')) : spent === null ? tr('En espera', 'Waiting') : tr('Tardó', 'Took')
      this.el.timeLimit[c].textContent = on && limit ? tr(`de ${clock(limit)}`, `of ${clock(limit)}`) : ''
      this.el.time[c].textContent = spent === null ? '0:00' : clock(spent)
      const left = on && limit ? Math.max(0, 1 - (spent ?? 0) / limit) : 0
      this.el.timeBar[c].style.transform = `scaleX(${left})`
      const hurried = on && limit > 0 && left < 0.2
      if (hurried && !this.player && !this.el.status[c].hasAttribute('data-hurry')) sound.play('hurry')
      this.el.status[c].toggleAttribute('data-hurry', hurried)
    }
  }

  private paintTaken(): void {
    const balance = material(this.state!.fen)
    for (const c of COLORS) {
      const pieces = byValue(this.state!.taken[c])
      const lead = c === 'w' ? balance : -balance
      this.el.taken[c].setAttribute('aria-label', pieces.length ? tr(`Ha capturado ${pieces.length} piezas`, `Captured ${pieces.length} pieces`) : tr('Sin capturas', 'No captures'))
      fill(this.el.taken[c], h('span', { class: 'glyphs' }, pieces.map((p) => figure(p, other(c))).join('')), lead > 0 && h('span', { class: 'lead' }, `+${lead}`))
    }
  }

  private paintMind(color: Color): void {
    const state = this.state!
    const { plan, think, active, illegal, waiting, paused } = state
    const thinking = active === color
    const thought = think[color].trim()
    const move = plan[color]
    const parts: Node[] = []
    if (spectator) {
      const totals = this.finalStats?.tally[color]
      const quote = totals && document.body.hasAttribute('data-no-chat')
        ? [tr('Precisión ', 'Accuracy ') + percent(totals.accuracy), duration(totals.ms), dollars(totals.usage?.cost ?? null)].join(' · ')
        : state.chat.findLast(line => line.color === color)?.text
      fill(this.el.mind[color],
        h('h2', { class: 'mind-title' }, SIDE[color], move && h('span', {}, figurine(move.san, color))),
        h('p', { class: 'plan', 'data-long': (quote?.length ?? 0) > LONG }, quote || '…'))
      return
    }
    if (illegal?.color === color) {
      parts.push(h('div', { class: 'foul' },
        h('p', {}, h('strong', {}, tr('Jugada ilegal: ', 'Illegal move: ')), illegal.attempt),
        h('p', { class: 'pips', role: 'img', 'aria-label': tr(`${illegal.count} de ${illegal.max} intentos`, `${illegal.count} of ${illegal.max} attempts`) }, ...Array.from({ length: illegal.max }, (_, i) => h('span', { 'data-on': i < illegal.count })))))
    }
    if (thinking) {
      parts.push(h('h2', { class: 'mind-title' }, paused ? tr('Se ha quedado a medias', 'Interrupted') : tr('Está pensando', 'Thinking')), h('div', { class: 'stream', tabindex: '0', 'aria-label': tr('Pensamiento en directo', 'Live thoughts') }, h('p', { class: 'think' }, thought)))
    } else if (move) {
      parts.push(h('h2', { class: 'mind-title' }, tr('Plan secreto', 'Secret plan'), h('span', {}, figurine(move.san, color))),
        h('p', { class: 'plan', 'data-long': move.thought.length > LONG }, move.thought || tr('No ha contado su plan.', 'No plan shared.')))
      if (thought) parts.push(h('div', { class: 'stream stream-old', tabindex: '0', 'aria-label': tr('Lo que pensó antes de mover', 'Thoughts before moving') }, h('p', { class: 'think' }, thought)))
    } else {
      parts.push(h('h2', { class: 'mind-title' }, waiting[color] ? tr('Sin conectar', 'Disconnected') : tr('Todavía sin plan', 'No plan yet')))
    }
    fill(this.el.mind[color], ...parts)
    const stream = this.el.mind[color].querySelector('.stream')
    if (stream) stream.scrollTop = stream.scrollHeight
  }

  /** Los trozos llegan varias veces por segundo: solo cambia el texto. */
  private paintThink(color: Color): void {
    const stream = this.el.mind[color].querySelector<HTMLElement>('.stream:not(.stream-old)')
    if (!stream) return
    const pinned = stream.scrollHeight - stream.scrollTop - stream.clientHeight < 40
    stream.firstElementChild!.textContent = this.state!.think[color].trimStart()
    if (pinned) stream.scrollTop = stream.scrollHeight
  }

  private paintChat(live: boolean): void {
    const { chat: box } = this.el
    const { chat, players } = this.state!
    const pinned = !live || box.scrollHeight - box.scrollTop - box.clientHeight < 60
    const row = ({ color, text }: MatchState['chat'][number]) => h('li', { class: `line line-${color}`, 'data-asks': text.includes('?'), 'data-long': text.length > LONG },
      h('span', { class: 'hidden-text' }, `${posterName(players[color].modelLabel)}: `), text)
    if (!chat.length && this.finalStats && document.body.hasAttribute('data-no-chat')) {
      const { w, b } = this.finalStats.tally
      fill(box, h('li', { class: 'summary-cost' },
        tr('Coste estimado de la partida ', 'Estimated game cost '), jointCost([w.usage?.cost ?? null, b.usage?.cost ?? null]),
        h('button', { type: 'button', onclick: () => this.openData() }, tr('Ver estadísticas', 'View stats'))))
      return
    }
    if (!chat.length) fill(box, h('li', { class: 'chat-empty' }, tr('Aún no se han dicho nada.', 'No banter yet.')))
    else if (!live) fill(box, ...chat.map(row))
    else {
      box.querySelector('.chat-empty')?.remove()
      const latest = row(chat.at(-1)!)
      latest.classList.add('fresh')
      box.append(latest)
    }
    if (pinned) box.scrollTop = box.scrollHeight
  }

  private paintMoves(follow = false): void {
    const { moves } = this.state!
    const cell = ({ move, quality, best }: MatchState['moves'][number]) => {
      const q = quality ? QUALITY[quality] : null
      return h('span', { class: `move move-${quality ?? 'plain'}`, title: q ? `${q.label}${best && best !== move.san ? tr(`. Mejor: ${best}`, `. Best: ${best}`) : ''}` : null },
        h('span', { 'aria-hidden': 'true' }, figurine(move.san, move.color)), h('span', { class: 'hidden-text' }, spoken(move.san)),
        q?.mark && h('span', { class: 'mark', 'aria-label': q.label }, q.mark))
    }
    const rows: HTMLElement[] = []
    for (let i = 0; i < moves.length; i += 2) {
      rows.push(h('li', {}, h('span', { class: 'move-number' }, i / 2 + 1), cell(moves[i]!), moves[i + 1] ? cell(moves[i + 1]!) : null))
    }
    const { scrollWidth, scrollLeft, clientWidth } = this.el.moves
    const pinned = scrollWidth - scrollLeft - clientWidth < 30
    fill(this.el.moves, ...(rows.length ? rows : [h('li', { class: 'moves-empty' }, tr('Sin jugadas todavía', 'No moves yet'))]))
    if (follow || pinned) this.el.moves.scrollLeft = this.el.moves.scrollWidth
  }

  // ------------------------------------------------- avisos sobre la cinta

  private paintSheet(): void {
    const state = this.state!
    const waiting = COLORS.filter((c) => state.waiting[c])
    const kind = state.end ? (this.readingChat ? '' : 'result') : state.paused ? 'paused' : waiting.length ? 'invite' : ''
    if (state.end?.winner) this.root.dataset.winner = state.end.winner
    else delete this.root.dataset.winner
    if (kind) this.root.dataset.sheet = kind
    else delete this.root.dataset.sheet
    const { sheet } = this.el
    sheet.className = `sheet sheet-${kind || 'none'}`
    if (kind === 'result') this.result(state)
    else if (kind === 'paused') {
      const { color, message } = state.paused!
      const retry = h('button', { type: 'button', class: 'go', onclick: () => { retry.disabled = true; void this.send('/api/resume', () => { retry.disabled = false }) } }, tr('Reintentar', 'Retry'))
      fill(sheet, h('div', { class: 'sheet-text', role: 'alert' },
        h('h2', { class: 'sheet-title' }, tr('Partida en pausa', 'Game paused')),
        h('p', {}, tr(`${state.players[color].modelLabel} (${state.players[color].company}) ha fallado. El reloj está parado.`, `${state.players[color].modelLabel} (${state.players[color].company}) failed. Clock paused.`)),
        h('p', { class: 'sheet-detail', tabindex: '0' }, message)),
      h('div', { class: 'sheet-actions' }, retry))
      retry.focus()
    } else if (kind === 'invite') fill(sheet, ...waiting.map((c) => this.invitation(c)))
    else fill(sheet)
    if (!kind) this.el.chat.scrollTop = this.el.chat.scrollHeight
  }

  private invitation(color: Color): HTMLElement {
    const url = this.invites.find((i) => i.color === color)?.url
    const text = tr(`Conéctate al servidor MCP «chess_table» en ${url} (HTTP, sin contraseña). Vas a jugar una partida de ajedrez con ${SIDE[color].toLowerCase()}. Llama a wait_for_turn, piensa tu jugada, envíala con make_move y repite hasta que termine la partida.`, `Connect to MCP server “chess_table” at ${url} (HTTP, no password). Play chess as ${SIDE[color].toLowerCase()}. Call wait_for_turn, choose a move, send it with make_move and repeat until the game ends.`)
    const copy = (label: string, value: string) => {
      const button = h('button', { type: 'button', class: 'go go-small', onclick: async () => {
        try { await navigator.clipboard.writeText(value); button.textContent = tr('Copiado', 'Copied') } catch { button.textContent = tr('Cópialo a mano', 'Copy manually') }
        void sleep(1600).then(() => { button.textContent = label })
      } }, label)
      return button
    }
    return h('div', { class: 'invite' },
      h('h2', { class: 'sheet-title' }, tr(`Esperando a ${this.state!.players[color].modelLabel}`, `Waiting for ${this.state!.players[color].modelLabel}`)),
      ...(url
        ? [h('p', { class: 'invite-url', tabindex: '0' }, url), h('p', { class: 'invite-text' }, text), h('div', { class: 'sheet-actions' }, copy(tr('Copiar instrucciones', 'Copy instructions'), text), copy(tr('Copiar dirección', 'Copy address'), url))]
        : [h('p', {}, tr('Preparando la dirección de conexión.', 'Preparing the connection address.'))]))
  }

  private result(state: MatchState): void {
    const { winner, reason, lastWords } = state.end!
    const loser = winner && other(winner)
    const farewell = lastWords ?? (loser ? state.chat.findLast((line) => line.color === loser)?.text : undefined)
    const title = winner ? posterName(state.players[winner].modelLabel) : reason === 'stopped' ? tr('Sin ganador', 'No winner') : tr('Tablas', 'Draw')
    const name = h('h2', { class: 'result-name' })
    const full = Math.ceil(state.moves.length / 2)
    const score = this.score()
    const going = Boolean(score && this.series!.next)
    const [first, second] = COLORS.map((c) => posterName(state.players[c].modelLabel))
    const standing = score && `${going ? tr(`Serie, partida ${this.series!.game} de ${this.series!.total}`, `Series, game ${this.series!.game} of ${this.series!.total}`) : tr('Serie terminada', 'Series over')}: ${first}${tr(' gana ', ' wins ')}${score.w}, ${second}${tr(' gana ', ' wins ')}${score.b}${score.draws ? tr(`, ${score.draws} en tablas`, `, ${score.draws} drawn`) : ''}.${going ? tr(' La siguiente empieza sola en unos segundos.', ' The next game starts automatically in a few seconds.') : ''}`
    fill(this.el.sheet,
      h('div', { class: 'result-main', role: 'status' }, winner && h('p', { class: `tag tag-${winner}` }, tr('Gana', 'Wins'), effortIcon(state.players[winner].effort)), name),
      h('div', { class: 'result-side' },
        h('p', { class: 'result-reason' }, `${endReason(reason, winner, state.players)} ${full === 1 ? tr('Una jugada.', 'One move.') : tr(`${full} jugadas.`, `${full} moves.`)}`),
        (!spectator || this.finalStats) && this.el.cost,
        standing && h('p', { class: 'result-series' }, standing),
        farewell && loser && h('p', { class: `result-words say-${loser}`, 'data-long': farewell.length > LONG }, h('span', {}, `${lastWords ? tr('Últimas palabras', 'Last words') : tr('Lo último que dijo', 'Last line from')} ${lastWords ? tr('de ', 'from ') : ''}${posterName(state.players[loser].modelLabel)}`), `«${farewell}»`),
        h('div', { class: 'sheet-actions' },
          ...(this.player ? [] : [going
            ? h('button', { type: 'button', class: 'go', onclick: () => void this.send('/api/stop') }, tr('Parar la serie', 'Stop series'))
            : h('button', { type: 'button', class: 'go', onclick: () => void this.rematch() }, score ? tr('Repetir la serie', 'Repeat series') : tr('Revancha', 'Rematch'))]),
          h('button', { type: 'button', class: this.player ? 'go' : 'go go-ghost', onclick: () => { if (this.player) this.player.start(); else watch(this.log) } }, this.player ? tr('Ver otra vez', 'Watch again') : tr('Ver repetición', 'Watch replay')),
          h('button', { type: 'button', class: 'plain', 'data-stats': true, onclick: () => this.openData() }, tr('Datos', 'Stats')),
          !spectator && h('button', { type: 'button', class: 'plain', onclick: () => void share(this.log) }, tr('Compartir', 'Share')),
          !spectator && h('button', { type: 'button', class: 'plain plain-history', onclick: openHistory }, tr('Historial', 'History')),
          !spectator && h('button', { type: 'button', class: 'plain', onclick: () => { if (this.player) return this.exitReplay(); if (this.series?.next) void this.send('/api/stop'); this.onNew() } }, this.player ? tr('Salir', 'Exit') : tr('Nuevo duelo', 'New duel')),
          h('button', { type: 'button', class: 'plain', onclick: () => { this.readingChat = true; this.paintSheet(); this.paintControls() } }, tr('Pique', 'Banter')))))
    fitName(name, title, { width: name.clientWidth, height: name.clientHeight })
    new ResizeObserver(() => { if (name.isConnected) fitName(name, title, { width: name.clientWidth, height: name.clientHeight }) }).observe(name)
  }

  // --------------------------------------------------------------- controles

  private paintControls(): void {
    this.el.viewButton.textContent = this.view === 'cinema' ? tr('Ver desde arriba', 'Top view') : tr('Ver en perspectiva', 'Perspective')
    this.el.stopButton.textContent = this.state?.end ? tr('Ver resultado', 'Show result') : this.stopArmed ? (this.series?.next ? tr('¿Seguro? Corta la serie', 'Stop series?') : tr('¿Seguro? Terminar', 'End game?')) : tr('Terminar', 'End game')
    this.el.stopButton.hidden = Boolean(this.state?.end) && !this.readingChat
  }

  private toggleView(): void {
    this.view = this.view === 'cinema' ? 'top' : 'cinema'
    this.root.dataset.view = this.view
    this.board?.setView(this.view)
    this.paintControls()
  }

  private stop(): void {
    if (this.state?.end) { this.readingChat = false; this.paintSheet(); this.paintControls(); return }
    if (this.stopArmed) { clearTimeout(this.stopArmed); this.stopArmed = 0; void this.send('/api/stop') }
    else this.stopArmed = window.setTimeout(() => { this.stopArmed = 0; this.paintControls() }, 3000)
    this.paintControls()
  }

  /** Revancha con los colores cambiados, como manda la costumbre. */
  private async rematch(): Promise<void> {
    const { config } = this.state!
    const next: MatchConfig = { ...config, white: config.black, black: config.white }
    await this.send('/api/match', undefined, next)
  }

  private async send(route: string, onError?: () => void, body?: unknown): Promise<void> {
    try {
      const reply = await post(route, body)
      if (reply.invites) this.setInvites(reply.invites)
    } catch (error) {
      onError?.()
      this.el.news.textContent = ''
      const text = h('p', { class: 'send-error', role: 'alert' }, `${tr('No se ha podido: ', 'Failed: ')}${error instanceof Error ? error.message : tr('el árbitro no responde', 'referee unavailable')}`)
      this.root.append(text)
      void sleep(4000).then(() => text.remove())
    }
  }
}

