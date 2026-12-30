import { rivalKey, type Duel, type History, type PlayedGame, type Rival, type Totals } from '../../../shared/history.ts'
import type { Color, EndReason } from '../../../shared/types.ts'
import { resolveAccents } from './color.ts'
import { fill, h, reducedMotion } from './dom.ts'
import { effortIcon } from './effort.ts'
import { openRanking } from './ranking.ts'
import { openHall, type Loaded } from './hall.ts'
import { canRematch, downloadGame, rematchGame, watchGame } from './games.ts'
import { amount, atLeast, dollars, duration, jointCost, percent } from './numbers.ts'
import { effortLabel } from './labels.ts'
import { figure, posterName } from './texts.ts'

const REASONS: Record<EndReason, string> = {
  checkmate: 'por mate', stalemate: 'por ahogado', repetition: 'por repetición', fifty: 'por la regla de 50', material: 'por falta de piezas',
  resign: 'por abandono', time: 'por tiempo', illegal: 'por ilegales', silence: 'por no mover', judges: 'por los jueces', stopped: 'paradas',
}
/** Datos que se comparan en cada cara a cara. */
const COLUMNS: [string, (t: Totals) => string][] = [
  ['Precisión', (t) => percent(t.accuracy)],
  ['Por jugada', (t) => duration(t.msPerMove)],
  ['Tokens por partida', (t) => amount(t.tokensPerGame)],
  ['Coste por partida', (t) => dollars(t.costPerGame)],
  ['Ilegales', (t) => String(t.illegal)],
]
const games = (n: number) => (n === 1 ? '1 partida' : `${n} partidas`)
const effort = (r: Rival) => (r.effort ? `Esfuerzo ${effortLabel(r.effort).toLowerCase()}` : r.company)

/** Un solo dato que falte en cualquiera de los dos deja la suma en un mínimo. */
const duelCost = ({ totalsA, totalsB }: Duel) => jointCost([totalsA.cost, totalsB.cost, ...(totalsA.unpriced + totalsB.unpriced ? [null] : [])])

function duelCard(duel: Duel): HTMLElement {
  const { a, b, winsA, draws, winsB } = duel
  const [nameA, nameB] = [posterName(a.label), posterName(b.label)]
  const accents = resolveAccents(a.accent, b.accent)
  const mirror = a.key === b.key
  const piece = (n: number, kind: string, label: string) => (n ? h('span', { class: `share-${kind}`, style: `flex-grow:${n}`, title: `${label}: ${n}` }) : null)
  const round = Math.round
  return h('article', { class: 'duel', style: `--w:${accents.w};--b:${accents.b}` },
    h('header', { class: 'bout' },
      h('div', { class: 'bout-side bout-w' }, h('h3', {}, nameA, effortIcon(a.effort)), h('small', {}, mirror ? 'Con blancas' : effort(a))),
      h('p', { class: 'bout-score', 'aria-label': `${nameA} ${winsA}, tablas ${draws}, ${nameB} ${winsB}` }, h('strong', {}, h('span', { class: 'odds-w' }, winsA), h('span', { class: 'odds-b' }, winsB)), h('small', {}, draws === 1 ? '1 tabla' : `${draws} tablas`)),
      h('div', { class: 'bout-side bout-b' }, h('h3', {}, nameB, effortIcon(b.effort)), h('small', {}, mirror ? 'Con negras' : effort(b)))),
    h('div', { class: 'share', 'aria-hidden': 'true' }, piece(winsA, 'a', `Gana ${nameA}`), piece(draws, 'draw', 'Tablas'), piece(winsB, 'b', `Gana ${nameB}`)),
    mirror
      ? h('p', {}, `${games(duel.games)} contra sí mismo.`)
      : h('p', {}, `${nameA} se lleva el ${round(duel.score)} % de los puntos en ${games(duel.games)}, ${duel.whiteA} con blancas. `,
        h('span', { class: 'duel-margin' }, `Si jugaran muchas más, lo probable es que quede entre el ${round(duel.low)} % y el ${round(duel.high)} %.`)),
    h('table', { class: 'figures' },
      h('thead', {}, h('tr', {}, h('td', {}), ...COLUMNS.map(([label]) => h('th', { scope: 'col' }, label)))),
      h('tbody', {}, ...([[nameA, duel.totalsA, 'w', a], [nameB, duel.totalsB, 'b', b]] as const).map(([name, t, c, rival]) =>
        h('tr', {}, h('th', { scope: 'row' }, h('span', { class: `key key-${c}` }, name), effortIcon(rival.effort)), ...COLUMNS.map(([, value]) => h('td', {}, value(t))))))),
    h('p', { class: 'duel-reasons' }, `Coste de todas sus partidas: ${duelCost(duel)}. `,
      `Terminaron: ${Object.entries(duel.reasons).sort((x, y) => y[1] - x[1]).map(([reason, n]) => `${n} ${REASONS[reason as EndReason]}`).join(', ')}.`))
}

const PAGE = 12
const when = new Intl.DateTimeFormat('es', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

/** Cartel de una partida acabada, con todo lo que se puede hacer con ella. */
function gameCard(game: PlayedGame, rematch: boolean): HTMLElement {
  const [white, black] = [posterName(game.white.modelLabel), posterName(game.black.modelLabel)]
  const title = `${white} contra ${black}`
  const accents = resolveAccents(game.white.accent, game.black.accent)
  const moves = Math.ceil(game.san.length / 2)
  const act = (kind: string, label: string, name: string, work: () => Promise<void> | void) => {
    const button = h('button', { type: 'button', class: kind, 'aria-label': name, onclick: async () => { try { await work() } catch { button.textContent = 'No disponible' } } }, label)
    return button
  }
  const side = (c: Color, name: string) => h('div', { class: `bout-side bout-${c}`, 'data-lost': game.winner !== null && game.winner !== c },
    h('h3', {}, name, effortIcon((c === 'w' ? game.white : game.black).effort)), h('small', {}, h('span', { class: 'fig', 'aria-hidden': 'true' }, figure('K', c)), ` ${game.cost[c] === null ? 'Coste sin datos' : dollars(game.cost[c])}`))
  return h('li', { class: 'game', style: `--w:${accents.w};--b:${accents.b}` },
    h('div', { class: 'bout' }, side('w', white),
      h('p', { class: 'bout-score' }, h('strong', {}, ...(game.winner === null ? ['½ ½'] : [h('span', { class: 'odds-w' }, game.winner === 'w' ? 1 : 0), h('span', { class: 'odds-b' }, game.winner === 'b' ? 1 : 0)])), h('small', {}, REASONS[game.reason])),
      side('b', black)),
    h('div', { class: 'game-foot' },
      h('p', {}, h('b', { class: 'game-cost' }, jointCost([game.cost.w, game.cost.b])), ` en ${moves === 1 ? '1 jugada' : `${moves} jugadas`}. ${when.format(new Date(game.date))}`),
      game.replay && act('go go-small', '▶ Ver partida', `Ver la partida ${title}`, () => watchGame(game.id)),
      rematch && act('go go-small go-ghost', 'Revancha', `Preparar la revancha de ${title}`, () => rematchGame(game)),
      act('link', 'PGN', `Descargar el PGN de ${title}`, () => downloadGame(game))))
}

/** Todas las partidas, de la más reciente a la más antigua. */
function gameList(played: PlayedGame[], rivals: History['rivals']): HTMLElement[] {
  const list = h('ol', { class: 'games' })
  const rematch = canRematch()
  const more = h('button', { type: 'button', class: 'go go-small go-ghost', onclick: () => show(PAGE) })
  let chosen = played
  let shown = 0
  const show = (count: number) => {
    const from = shown
    const focused = document.activeElement === more
    list.append(...chosen.slice(shown, shown + count).map((game) => gameCard(game, rematch)))
    shown = Math.min(chosen.length, shown + count)
    more.hidden = shown >= chosen.length
    more.textContent = `Ver más. Quedan ${chosen.length - shown}`
    // Con el botón se iría también el foco del teclado.
    if (more.hidden && focused) list.children[from]?.querySelector('button')?.focus()
  }
  const pick = h('select', { class: 'games-pick', 'aria-label': 'Ver las partidas de', onchange: () => {
    chosen = played.filter((game) => !pick.value || [game.white, game.black].some((p) => rivalKey(p) === pick.value))
    shown = 0
    fill(list)
    show(PAGE)
  } }, h('option', { value: '' }, 'Todos los modelos'), ...rivals.map((r) => h('option', { value: r.key }, `${posterName(r.label)}${r.effort ? `, ${effort(r).toLowerCase()}` : ''} (${r.games})`)))
  show(PAGE)
  return [pick, ...(rematch ? [] : [h('p', { class: 'games-busy' }, 'Hay un duelo en marcha: la revancha estará disponible cuando termine.')]), list, more]
}

/** Cifra grande que sube hasta su valor. */
function counter(label: string, value: number | null, format: (n: number) => string, missing = 0): HTMLElement {
  const number = h('dd', {}, atLeast(value, missing, format))
  if (!reducedMotion.matches && value) {
    const begun = performance.now()
    const tick = (now: number) => {
      const k = Math.min(1, Math.max(0, now - begun) / 900)
      number.textContent = atLeast(k === 1 ? value : value * (1 - (1 - k) ** 3), missing, format)
      if (k < 1) requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  }
  return h('div', {}, h('dt', {}, label), number)
}

const TABS: [string, (history: Loaded) => HTMLElement[]][] = [
  ['Partidas', (history) => gameList(history.played, history.rivals)],
  ['Cara a cara', (history) => history.duels.map(duelCard)],
]

export function openHistory(): void {
  openHall('Historial', ['Clasificación', openRanking], (history) => {
    const panel = h('div', { class: 'hall-panel', role: 'tabpanel', id: 'hall-panel' })
    const tabs = TABS.map(([label], i) => h('button', { type: 'button', role: 'tab', 'aria-controls': 'hall-panel', onclick: () => open(i) }, label))
    const open = (index: number) => {
      tabs.forEach((tab, i) => { tab.setAttribute('aria-selected', String(i === index)); tab.tabIndex = i === index ? 0 : -1 })
      panel.setAttribute('aria-label', TABS[index]![0])
      panel.parentElement?.scrollTo({ top: 0 })
      fill(panel, ...TABS[index]![1](history))
    }
    const bar = h('div', { class: 'hall-tabs', role: 'tablist', 'aria-label': 'Historial', onkeydown: (event: KeyboardEvent) => {
      const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key]
      if (!step) return
      event.preventDefault()
      const next = (tabs.indexOf(document.activeElement as HTMLButtonElement) + step + tabs.length) % tabs.length
      tabs[next]!.focus()
      open(next)
    } }, ...tabs)
    open(0)
    const all = (key: 'cost' | 'tokens') => { const known = history.rivals.flatMap((r) => r[key] ?? []); return known.length ? known.reduce((a, b) => a + b, 0) : null }
    const missing = (key: 'unpriced' | 'uncounted') => history.rivals.reduce((n, r) => n + r[key], 0)
    return [
      h('dl', { class: 'hall-totals' }, counter('Partidas', history.games, (n) => String(Math.round(n))), counter('Modelos', history.rivals.length, (n) => String(Math.round(n))), counter('Coste total', all('cost'), dollars, missing('unpriced')), counter('Tokens', all('tokens'), amount, missing('uncounted'))),
      bar, panel, h('p', { class: 'data-notes' }, 'Los costes son a precio de API. Con una suscripción son orientativos, no un cargo.'),
    ]
  })
}
