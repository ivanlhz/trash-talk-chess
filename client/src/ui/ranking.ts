import { tr } from './locale.ts'
import { ELO_MIN_GAMES, type Elo } from '../../../shared/elo.ts'
import type { History, Totals } from '../../../shared/history.ts'
import { sound } from './audio.ts'
import { forInk } from './color.ts'
import { h, reducedMotion } from './dom.ts'
import { effortIcon, LEVELS } from './effort.ts'
import { fitName } from './fit.ts'
import { openHall } from './hall.ts'
import { openHistory } from './history.ts'
import { amount, atLeast, dollars, duration, percent } from './numbers.ts'
import { sorted, type Direction } from './sort.ts'
import { effortLabel } from './labels.ts'
import { figure, posterName } from './texts.ts'

type Ranked = History['rivals'][number]
const rated = (elo: Elo | null): elo is Elo => elo !== null && elo.games >= ELO_MIN_GAMES

/** Con menos partidas el puesto puede cambiar en cualquier momento. */
const SETTLED = 10
const record = (r: Ranked) => h('span', { class: 'record' }, h('b', {}, r.wins), r.wins === 1 ? tr(' victoria, ', ' win, ') : tr(' victorias, ', ' wins, '), h('b', {}, r.draws), r.draws === 1 ? tr(' tabla, ', ' draw, ') : tr(' tablas, ', ' draws, '), h('b', {}, r.losses), r.losses === 1 ? tr(' derrota', ' loss') : tr(' derrotas', ' losses'))
const provisional = (r: Ranked) => (r.elo!.games < SETTLED ? h('span', { class: 'provisional' }, 'Provisional') : null)

function podium(top: Ranked[]): HTMLElement {
  const step = (r: Ranked, i: number) => {
    const name = h('h3', { class: 'step-name' })
    new ResizeObserver(() => fitName(name, posterName(r.label), { width: name.clientWidth, height: name.clientHeight })).observe(name)
    return h('li', { class: `step step-${i + 1}`, style: `--side:${forInk(r.accent)}` },
      h('p', { class: 'step-who' }, i === 0 && h('span', { class: 'step-crown', 'aria-hidden': 'true' }, figure('K', 'b')), h('span', { class: 'tag' }, r.company), effortIcon(r.effort), provisional(r)),
      name,
      h('div', { class: 'step-block' }, h('span', { class: 'step-place' }, i + 1),
        h('div', {}, h('p', { class: 'step-elo' }, tens(r.elo!.rating), h('small', {}, ` ± ${tens(r.elo!.margin)} ELO`)), record(r))))
  }
  return h('ol', { class: 'podium' }, ...top.map(step))
}

/** A decenas: afinar más daría una precisión que no hay. */
const tens = (n: number) => Math.round(n / 10) * 10

const shownElos = (rivals: History['rivals']) => rivals.flatMap((r) => (r.elo && r.elo.games >= ELO_MIN_GAMES ? [r.elo] : []))
const shownGroups = (rivals: History['rivals']) => [...new Set(shownElos(rivals).map((e) => e.group))]

function eloCell(elo: Elo | null, groups: number[]): HTMLElement {
  if (!elo || elo.games < ELO_MIN_GAMES) {
    const missing = ELO_MIN_GAMES - (elo?.games ?? 0)
    return h('td', { class: 'elo-missing' }, missing === 1 ? tr('Falta 1 partida', '1 more game needed') : tr(`Faltan ${missing} partidas`, `${missing} more games needed`))
  }
  return h('td', { class: 'elo' }, tens(elo.rating), h('small', {}, `± ${tens(elo.margin)}${groups.length > 1 ? tr(`, grupo ${groups.indexOf(elo.group) + 1}`, `, group ${groups.indexOf(elo.group) + 1}`) : ''}`))
}

function eloNotes(rivals: History['rivals']): HTMLElement[] {
  return [
    h('p', {}, tr(`El ELO relativo compara solo a los modelos que han jugado aquí: 1500 es la media y no equivale al de Lichess o chess.com. El valor real estará casi siempre dentro del margen (±). Hacen falta ${ELO_MIN_GAMES} partidas contra otros modelos.`, `Relative Elo compares local players only. The average is 1500, unrelated to Lichess or chess.com ratings. The margin (±) shows uncertainty. At least ${ELO_MIN_GAMES} games against other models are required.`)),
    ...(shownElos(rivals).some((e) => e.sweep) ? [h('p', {}, tr('Si un modelo lo gana o lo pierde todo, su ELO es una estimación prudente: la distancia real puede ser mayor.', 'If a model wins or loses every game, its Elo is conservative. The actual gap may be larger.'))] : []),
    ...(shownGroups(rivals).length > 1 ? [h('p', {}, tr('Los ELO de grupos distintos no se pueden comparar: esos modelos aún no tienen rivales en común.', 'Ratings from different groups cannot be compared until the models share opponents.'))] : []),
  ]
}


interface Column { label: string; value(r: Ranked): number | string | null; show?(r: Ranked): string }
const total = (key: keyof Totals, label: string, format: (n: number | null) => string = String): Column => ({ label, value: (r) => r[key], show: (r) => format(r[key]) })
const ELO: Column = { label: tr('ELO relativo', 'Relative Elo'), value: (r) => (rated(r.elo) ? r.elo.rating : null) }
const COLUMNS: Column[] = [
  { label: tr('Modelo', 'Model'), value: (r) => `${posterName(r.label)} ${LEVELS.indexOf(r.effort)}` }, ELO,
  total('games', tr('Partidas', 'Games')), total('wins', tr('Gana', 'Wins')), total('draws', tr('Tablas', 'Draws')), total('losses', tr('Pierde', 'Losses')),
  total('accuracy', tr('Precisión', 'Accuracy'), percent), total('msPerMove', tr('Por jugada', 'Per move'), duration), total('tokensPerGame', tr('Tokens por partida', 'Tokens per game'), amount),
  total('illegal', tr('Ilegales', 'Illegal moves')), total('costPerGame', tr('Coste por partida', 'Cost per game'), dollars), { label: tr('Coste total', 'Total cost'), value: (r) => r.cost, show: (r) => atLeast(r.cost, r.unpriced, dollars) },
]

/** Tabla de todos los modelos; se ordena pulsando cualquier cabecera. */
function table(rivals: Ranked[], places: Map<Ranked, number>, groups: number[]): HTMLElement {
  let chosen = ELO
  let direction: Direction = 'descending'
  const rows = new Map(rivals.map((r) => [r, h('tr', { style: `--side:${forInk(r.accent)}` },
    h('th', { scope: 'row' }, h('div', { class: 'who' }, h('span', { class: 'who-place' }, places.get(r) ?? '–'),
      h('span', {}, h('span', { class: 'who-name' }, posterName(r.label), effortIcon(r.effort)), h('small', {}, r.company)))),
    eloCell(r.elo, groups), ...COLUMNS.slice(2).map((c) => h('td', {}, c.show!(r))))]))
  const heads = COLUMNS.map((column) => h('th', { scope: 'col' }, h('button', { type: 'button', onclick: () => sort(column) }, column.label)))
  const body = h('tbody', {})

  const arrange = () => {
    heads.forEach((head, i) => { if (COLUMNS[i] === chosen) head.setAttribute('aria-sort', direction); else head.removeAttribute('aria-sort') })
    let order = sorted(rivals, chosen.value, direction)
    // El ELO solo ordena dentro de cada grupo: entre grupos no dice nada.
    if (chosen === ELO) order = sorted(order, (r) => (rated(r.elo) ? groups.indexOf(r.elo.group) : null), 'ascending')
    body.append(...order.map((r) => rows.get(r)!))
  }
  const sort = (column: Column) => {
    direction = column !== chosen ? (column === COLUMNS[0] ? 'ascending' : 'descending') : direction === 'ascending' ? 'descending' : 'ascending'
    chosen = column
    const before = new Map([...rows.values()].map((row) => [row, row.offsetTop]))
    arrange()
    if (reducedMotion.matches) return
    for (const [row, top] of before) {
      const moved = top - row.offsetTop
      if (moved) row.animate([{ transform: `translateY(${moved}px)` }, { transform: 'none' }], { duration: 380, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' })
    }
  }
  arrange()
  return h('div', { class: 'figures-scroll', tabindex: '0', role: 'group', 'aria-label': tr('Todos los modelos', 'All models') },
    h('table', { class: 'figures standings' }, h('thead', {}, h('tr', {}, ...heads)), body))
}

export function openRanking(): void {
  openHall(tr('Clasificación', 'Rankings'), [tr('Historial', 'History'), openHistory], ({ rivals }) => {
    const ranked = sorted(rivals.filter((r) => rated(r.elo)), (r) => r.elo!.rating, 'descending')
    // Primero el grupo con más modelos: el podio es suyo.
    const boards = shownGroups(rivals).map((group) => ranked.filter((r) => r.elo!.group === group)).sort((a, b) => b.length - a.length)
    const places = new Map(boards.flatMap((board) => board.map((r, i) => [r, i + 1] as const)))
    const top = boards[0]?.slice(0, 3) ?? []
    if (top.length === 3) sound.play('podium')
    return [
      top.length === 3 ? podium(top) : h('p', { class: 'data-empty' }, tr(`El podio aún está vacío: hacen falta tres modelos con ${ELO_MIN_GAMES} partidas contra otros.`, `The podium needs three models with ${ELO_MIN_GAMES} games against others.`)),
      h('p', { class: 'standings-hint' }, tr('Pulsa una columna para ordenar. El número de color es el puesto por ELO.', 'Click a column to sort. The colored number is the Elo rank.')),
      table(rivals, places, boards.map((board) => board[0]!.elo!.group)),
      h('ul', { class: 'levels', 'aria-label': tr('Niveles de esfuerzo', 'Effort levels') }, ...LEVELS.map((level) => h('li', {}, effortIcon(level), tr(`Esfuerzo ${effortLabel(level).toLowerCase()}`, `Effort ${effortLabel(level).toLowerCase()}`)))),
      h('div', { class: 'data-notes' }, ...eloNotes(rivals),
        h('p', {}, tr(`Si los márgenes de dos modelos se pisan, todavía no se sabe cuál es mejor. «Provisional» es con menos de ${SETTLED} partidas.`, `Overlapping margins leave the ranking uncertain. Provisional means fewer than ${SETTLED} games.`)),
        h('p', {}, tr('El mismo modelo con otro esfuerzo cuenta como otro rival. Las partidas que paras tú no cuentan. Los costes son a precio de API: con una suscripción son orientativos, no un cargo.', 'Each effort level counts as a separate player. Manually stopped games are excluded. API prices are estimates for subscriptions.'))),
    ]
  })
}
