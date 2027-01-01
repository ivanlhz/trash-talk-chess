import { tr } from './locale.ts'
import { localizeSetup } from './providerLabels.ts'
import { switchLanguage } from './locale.ts'
import type { Color, MatchConfig, PlayerConfig, ProviderInfo } from '../../../shared/types.ts'
import { sound, soundButton } from './audio.ts'
import { rematchPlayer, restore, usable, withModel, type SetupData } from './choice.ts'
import { resolveAccents } from './color.ts'
import { fill, h, post } from './dom.ts'
import { fitName } from './fit.ts'
import { effortIcon } from './effort.ts'
import { openRanking } from './ranking.ts'
import { openHistory } from './history.ts'
import { openPicker } from './picker.ts'
import type { Territory } from './territory.ts'
import { effortLabel } from './labels.ts'
import { figure, posterName, SIDE } from './texts.ts'

type Settings = Pick<MatchConfig, 'language' | 'moveSeconds' | 'maxMoves' | 'games'>

const STORE = 'trash-talk-chess:duelo'
const EMPTY: PlayerConfig = { provider: '', model: '', modelLabel: '', effort: '', persona: '' }
const SEARCH_FROM = 8

function remembered(): Partial<MatchConfig> {
  try { return JSON.parse(localStorage.getItem(STORE) ?? '{}') ?? {} } catch { return {} }
}

/** Pantalla para montar el duelo: dos esquinas enfrentadas y los ajustes debajo. */
export class SetupView {
  readonly root = h('main', { class: 'setup' })
  private readonly territory: Territory
  private readonly onStarted: (invites: { color: Color; url: string }[]) => void
  private data: SetupData | null = null
  private players: Record<Color, PlayerConfig> = { w: { ...EMPTY }, b: { ...EMPTY } }
  private settings: Settings = { language: 'es', moveSeconds: 300, maxMoves: 60, games: 1 }
  private readonly corners: Record<Color, HTMLElement> = { w: h('section', { class: 'corner corner-w', 'aria-label': tr('Esquina de las blancas', 'White corner') }), b: h('section', { class: 'corner corner-b', 'aria-label': tr('Esquina de las negras', 'Black corner') }) }
  private readonly notice = h('p', { class: 'setup-notice', role: 'alert' })
  /** Rivales pedidos para una revancha, hasta comprobar con el árbitro si siguen disponibles. */
  private wanted: Record<Color, PlayerConfig> | null = null
  private warning = ''
  private readonly start = h('button', { type: 'submit', class: 'go' }, tr('Empezar el duelo', 'Start duel'))
  private readonly form: HTMLFormElement

  constructor(territory: Territory, onStarted: (invites: { color: Color; url: string }[]) => void) {
    this.territory = territory
    this.onStarted = onStarted
    this.form = h('form', { class: 'terms', onsubmit: (event: Event) => { event.preventDefault(); void this.submit() } })
    new ResizeObserver(() => this.fit()).observe(this.root)
  }

  /** Deja elegidos a los dos rivales de una partida anterior. */
  prepare(white: PlayerConfig, black: PlayerConfig): void {
    this.wanted = { w: white, b: black }
    if (this.data) this.choose()
  }

  async show(): Promise<void> {
    sound.music('menu')
    sound.tension(0)
    this.territory.setWin(50)
    this.territory.setThinking(null)
    if (this.data) { this.render(); void this.refresh(); return }
    fill(this.root, soundButton('mute sound-alone'), h('div', { class: 'loading', role: 'status' },
      h('p', { class: 'wordmark' }, 'Trash Talk Chess'), h('p', { class: 'loading-text' }, tr('Buscando rivales en este equipo', 'Looking for players on this computer'))))
    try {
      const response = await fetch('/api/setup')
      if (!response.ok) throw new Error(String(response.status))
      this.data = localizeSetup(await response.json() as SetupData)
    } catch {
      fill(this.root, soundButton('mute sound-alone'), h('div', { class: 'loading', role: 'alert' },
        h('p', { class: 'wordmark' }, 'Trash Talk Chess'), h('p', { class: 'loading-text' }, tr('El árbitro no responde. Comprueba que el servidor sigue abierto.', 'Referee offline. Check that the server is running.')),
        h('button', { type: 'button', class: 'go', onclick: () => void this.show() }, tr('Reintentar', 'Retry'))))
      return
    }
    this.choose()
    this.wanted = null
    this.render()
  }

  /** Al volver, puede haber conexiones nuevas; no se repinta mientras se usa un control. */
  private async refresh(): Promise<void> {
    try {
      const response = await fetch('/api/setup')
      if (!response.ok) return
      this.data = localizeSetup(await response.json() as SetupData)
      // Con un selector abierto, cambiar la conexión mezclaría la nueva con un modelo de la anterior.
      if (!this.root.isConnected || this.root.contains(document.activeElement) || document.querySelector('dialog[open]')) return
      if (this.wanted) this.choose()
      this.wanted = null
      this.render()
    } catch { /* se queda la lista anterior */ }
  }

  // ------------------------------------------------------------- elección

  private provider(id: string): ProviderInfo | undefined { return this.data!.providers.find((p) => p.id === id) }

  private pick(id: string, persona: string): PlayerConfig {
    const provider = this.provider(id)!
    return withModel({ ...EMPTY, provider: id, persona }, provider.models[0])
  }

  private choose(): void {
    const { providers, personas } = this.data!
    const saved = remembered()
    const ready = providers.filter((p) => p.status === 'ready' && p.id !== 'sparring').map((p) => p.id)
    const white = usable(this.data!, 'claude')?.id ?? ready[0] ?? 'sparring'
    const black = usable(this.data!, 'codex')?.id ?? ready.find((id) => id !== white) ?? 'sparring'
    const usual = { w: this.pick(white, personas[0]!.id), b: this.pick(black, (personas[1] ?? personas[0]!).id) }
    this.warning = ''
    if (this.wanted) {
      const [w, b] = [rematchPlayer(this.data!, this.wanted.w, usual.w), rematchPlayer(this.data!, this.wanted.b, usual.b)]
      this.players = { w: w.player, b: b.player }
      this.warning = [...new Set([w.problem, b.problem])].filter(Boolean).join(' ')
    } else this.players = { w: restore(this.data!, saved.white) ?? usual.w, b: restore(this.data!, saved.black) ?? usual.b }
    if (saved.language === 'en') this.settings.language = 'en'
    if (Number.isFinite(saved.moveSeconds)) this.settings.moveSeconds = saved.moveSeconds!
    if (Number.isFinite(saved.maxMoves)) this.settings.maxMoves = saved.maxMoves!
    if (saved.games! >= 1) this.settings.games = saved.games!
  }

  private config(): MatchConfig { return { white: this.players.w, black: this.players.b, ...this.settings } }

  private save(): void {
    // Lo que se elige a mano manda sobre la revancha pendiente.
    this.wanted = null
    this.warning = this.notice.textContent = ''
    try { localStorage.setItem(STORE, JSON.stringify(this.config())) } catch { /* Sin almacenamiento solo se pierde el recuerdo. */ }
  }

  private change(color: Color, player: PlayerConfig): void {
    this.players[color] = player
    this.save()
    this.paint(color)
  }

  // -------------------------------------------------------------- pintado

  private render(): void {
    const number = (key: 'moveSeconds' | 'maxMoves' | 'games', label: string, max: number, min = 0) => h('label', { class: 'term' }, h('span', {}, label),
      h('input', {
        type: 'number', min, max, step: 1, required: true, value: this.settings[key], 'aria-description': min ? tr('Alternan los colores', 'Colors alternate') : tr('0 quita el límite', '0 removes the limit'),
        oninput: (event: Event) => { const n = (event.target as HTMLInputElement).valueAsNumber; if (Number.isFinite(n)) { this.settings[key] = n; this.save() } },
      }))
    fill(this.form,
      h('fieldset', { class: 'term' }, h('legend', {}, tr('Se pican en', 'Banter language')), this.radios('idioma', [{ id: 'es', label: tr('Español', 'Spanish') }, { id: 'en', label: tr('Inglés', 'English') }], this.settings.language, (id) => { this.settings.language = id as 'es' | 'en'; this.save() })),
      number('moveSeconds', tr('Segundos por jugada', 'Seconds per move'), 3600),
      number('maxMoves', tr('Límite de jugadas', 'Move limit'), 300),
      h('p', { class: 'term-hint' }, tr('Con 0 no hay límite.', '0 for unlimited.')),
      number('games', tr('Partidas seguidas', 'Games in a row'), 50, 1),
      this.notice, this.start)
    this.notice.textContent = this.warning
    fill(this.root,
      h('div', { class: 'wordmark-row' }, h('p', { class: 'wordmark wordmark-small' }, 'Trash Talk Chess'), h('button', { type: 'button', class: 'link', onclick: openRanking }, tr('Clasificación', 'Rankings')), h('button', { type: 'button', class: 'link', onclick: openHistory }, tr('Historial', 'History')), h('button', { type: 'button', class: 'link', onclick: switchLanguage, title: tr('Interfaz en inglés', 'Spanish interface') }, tr('EN', 'ES')), soundButton('mute')),
      this.corners.w, this.corners.b,
      h('button', { type: 'button', class: 'swap', onclick: () => this.swap() }, tr('Cambiar lados', 'Swap sides')),
      this.form)
    this.paint('w')
    this.paint('b')
  }

  private radios(name: string, options: { id: string; label: string; icon?: Node | null }[], value: string, onPick: (id: string) => void): HTMLElement {
    return h('div', { class: 'choices' }, ...options.map((o) => h('label', { class: 'choice' },
      h('input', { type: 'radio', name, value: o.id, checked: o.id === value, onchange: () => onPick(o.id) }), h('span', {}, o.icon, o.label))))
  }

  private paint(color: Color): void {
    const { personas } = this.data!
    const player = this.players[color]
    const provider = this.provider(player.provider)!
    const model = provider.models.find((m) => m.id === player.model)
    const corner = this.corners[color]
    const focus = corner.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.key : undefined
    const field = (label: string, control: Node) => h('div', { class: 'field' }, h('span', { class: 'field-label' }, label), control)
    const opener = (key: string, text: string, action: string, onclick: () => void) => h('button', { type: 'button', class: 'select', 'data-key': key, 'aria-haspopup': 'dialog', 'aria-label': `${action}: ${text}`, onclick }, h('span', {}, text))

    fill(corner,
      h('p', { class: 'corner-side' }, h('span', { class: 'corner-king', 'aria-hidden': 'true' }, figure('K', color)), SIDE[color]),
      h('div', { class: 'poster' }, h('p', { class: 'tag' }, provider.company), h('h2', { class: 'poster-name' })),
      h('div', { class: 'fields' },
        field(tr('Conexión', 'Connection'), opener('provider', provider.label, tr('Cambiar conexión', 'Change connection'), () => this.pickProvider(color))),
        field(tr('Modelo', 'Model'), opener('model', player.modelLabel || tr('Elige un modelo', 'Choose a model'), tr('Cambiar modelo', 'Change model'), () => this.pickModel(color))),
        model?.efforts?.length
          ? field(tr('Esfuerzo', 'Effort'), this.radios(`esfuerzo-${color}`, model.efforts.map((id) => ({ id, label: effortLabel(id), icon: effortIcon(id) })), player.effort, (effort) => { this.players[color] = { ...this.players[color], effort }; this.save() }))
          : null,
        field(tr('Carácter', 'Personality'), this.radios(`caracter-${color}`, personas, player.persona, (persona) => { this.players[color] = { ...this.players[color], persona }; this.save() })),
        h('p', { class: 'field-hint' }, provider.hint)))
    if (focus) corner.querySelector<HTMLElement>(`[data-key="${focus}"]`)?.focus()

    const accents = resolveAccents(this.provider(this.players.w.provider)?.accent ?? '', this.provider(this.players.b.provider)?.accent ?? '')
    this.territory.setAccents(accents)
    this.territory.punch(color, 0.9)
    this.fit()
  }

  private fit(): void {
    if (!this.data || !this.root.isConnected) return
    for (const color of ['w', 'b'] as const) {
      const name = this.corners[color].querySelector<HTMLElement>('.poster-name')
      if (name) fitName(name, posterName(this.players[color].modelLabel || tr('¿Quién?', 'Who?')), { width: name.clientWidth, height: name.clientHeight })
    }
  }

  // ------------------------------------------------------------- acciones

  private pickProvider(color: Color): void {
    const order = { ready: 0, external: 1, needs: 2 }
    openPicker({
      title: tr(`¿Quién juega con ${SIDE[color].toLowerCase()}?`, `Who plays ${SIDE[color].toLowerCase()}?`), over: this.corners[color], selected: this.players[color].provider,
      options: [...this.data!.providers].sort((a, b) => order[a.status] - order[b.status])
        .map((p) => ({ id: p.id, label: p.label, detail: p.hint, accent: p.accent, disabled: p.status === 'needs' })),
      onPick: ({ id }) => this.change(color, this.pick(id, this.players[color].persona)),
    })
  }

  private pickModel(color: Color): void {
    const provider = this.provider(this.players[color].provider)!
    const free = provider.freeModel ?? false
    openPicker({
      title: tr(`Modelos de ${provider.label}`, `Models for ${provider.label}`), over: this.corners[color], selected: this.players[color].model, options: provider.models, free,
      search: provider.models.length > SEARCH_FROM ? tr(`Buscar entre ${provider.models.length} modelos`, `Search ${provider.models.length} models`) : free ? tr('Escribe un nombre', 'Enter a name') : undefined,
      onPick: ({ id, label }) => this.change(color, withModel(this.players[color], provider.models.find((m) => m.id === id) ?? { id, label })),
    })
  }

  private swap(): void {
    this.players = { w: this.players.b, b: this.players.w }
    this.save()
    this.paint('w')
    this.paint('b')
    this.territory.punch('w', 2.2, 0.35)
    this.territory.punch('b', 2.2, 0.65)
  }

  private async submit(): Promise<void> {
    // Si no se pudo comprobar la revancha al llegar la lista nueva, se comprueba antes de gastar nada.
    if (this.wanted) {
      this.choose()
      this.wanted = null
      this.render()
      if (this.warning) return
    }
    const empty = (['w', 'b'] as const).find((c) => !this.players[c].model)
    if (empty) { this.notice.textContent = tr(`Falta elegir el modelo de las ${SIDE[empty].toLowerCase()}.`, `Choose a model for ${SIDE[empty].toLowerCase()}.`); return }
    this.start.disabled = true
    this.save()
    try {
      const { invites } = await post('/api/match', this.config())
      this.onStarted(invites)
    } catch (error) {
      this.notice.textContent = `${tr('No se ha podido empezar: ', 'Could not start: ')}${error instanceof Error ? error.message : tr('error desconocido', 'unknown error')}`
    } finally {
      this.start.disabled = false
    }
  }
}
