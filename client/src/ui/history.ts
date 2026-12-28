import { ELO_MIN_GAMES, type Elo } from '../../../shared/elo.ts'
import type { Duel, History, PlayedGame, Rival, Totals } from '../../../shared/history.ts'
import type { EndReason } from '../../../shared/types.ts'
import { resolveAccents } from './color.ts'
import { fill, h } from './dom.ts'
import { downloadGame, watchGame } from './games.ts'
import { amount, dollars, duration, percent } from './numbers.ts'
import { effortLabel, posterName } from './texts.ts'

const REASONS: Record<EndReason, string> = {
  checkmate: 'por mate', stalemate: 'por ahogado', repetition: 'por repetición', fifty: 'por la regla de 50', material: 'por falta de piezas',
  resign: 'por abandono', time: 'por tiempo', illegal: 'por ilegales', silence: 'por no mover', judges: 'por los jueces', stopped: 'paradas',
}
const COLUMNS: [string, (t: Totals) => string][] = [
  ['Precisión', (t) => percent(t.accuracy)],
  ['Por jugada', (t) => duration(t.msPerMove)],
  ['Tokens por partida', (t) => amount(t.tokensPerGame)],
  ['Coste por partida', (t) => dollars(t.costPerGame)],
  ['Ilegales', (t) => String(t.illegal)],
]
const games = (n: number) => (n === 1 ? '1 partida' : `${n} partidas`)
const effort = (r: Rival) => (r.effort ? `Esfuerzo ${effortLabel(r.effort).toLowerCase()}` : r.company)

function duelCard(duel: Duel): HTMLElement {
  const { a, b, winsA, draws, winsB } = duel
  const [nameA, nameB] = [posterName(a.label), posterName(b.label)]
  const accents = resolveAccents(a.accent, b.accent)
  const mirror = a.key === b.key
  const piece = (n: number, kind: string, label: string) => (n ? h('span', { class: `share-${kind}`, style: `flex-grow:${n}`, title: `${label}: ${n}` }) : null)
  const round = Math.round
  return h('article', { class: 'duel', style: `--w:${accents.w};--b:${accents.b}` },
    h('header', { class: 'duel-head' },
      h('h3', { class: 'duel-a' }, nameA, h('small', {}, mirror ? 'Con blancas' : effort(a))),
      h('p', { class: 'duel-score', 'aria-label': `${nameA} ${winsA}, tablas ${draws}, ${nameB} ${winsB}` }, h('span', {}, winsA), h('span', { class: 'duel-draws' }, draws === 1 ? '1 tabla' : `${draws} tablas`), h('span', {}, winsB)),
      h('h3', { class: 'duel-b' }, nameB, h('small', {}, mirror ? 'Con negras' : effort(b)))),
    h('div', { class: 'share', 'aria-hidden': 'true' }, piece(winsA, 'a', `Gana ${nameA}`), piece(draws, 'draw', 'Tablas'), piece(winsB, 'b', `Gana ${nameB}`)),
    mirror
      ? h('p', {}, `${games(duel.games)} contra sí mismo.`)
      : h('p', {}, `${nameA} se lleva el ${round(duel.score)} % de los puntos en ${games(duel.games)}, ${duel.whiteA} con blancas. `,
        h('span', { class: 'duel-margin' }, `Si jugaran muchas más, lo probable es que quede entre el ${round(duel.low)} % y el ${round(duel.high)} %.`)),
    h('table', { class: 'figures' },
      h('thead', {}, h('tr', {}, h('td', {}), ...COLUMNS.map(([label]) => h('th', { scope: 'col' }, label)))),
      h('tbody', {}, ...([[nameA, duel.totalsA, 'w'], [nameB, duel.totalsB, 'b']] as const).map(([name, t, c]) =>
        h('tr', {}, h('th', { scope: 'row' }, h('span', { class: `key key-${c}` }, name)), ...COLUMNS.map(([, value]) => h('td', {}, value(t))))))),
    h('p', { class: 'duel-reasons' }, `Terminaron: ${Object.entries(duel.reasons).sort((x, y) => y[1] - x[1]).map(([reason, n]) => `${n} ${REASONS[reason as EndReason]}`).join(', ')}.`))
}

/** A decenas: afinar más daría una precisión que no hay. */
const tens = (n: number) => Math.round(n / 10) * 10

const shownElos = (rivals: History['rivals']) => rivals.flatMap((r) => (r.elo && r.elo.games >= ELO_MIN_GAMES ? [r.elo] : []))
const shownGroups = (rivals: History['rivals']) => [...new Set(shownElos(rivals).map((e) => e.group))]

function eloCell(elo: Elo | null, groups: number[]): HTMLElement {
  const missing = ELO_MIN_GAMES - (elo?.games ?? 0)
  if (!elo || missing > 0) return h('td', { class: 'elo-missing' }, missing === 1 ? 'Falta 1 partida' : `Faltan ${missing} partidas`)
  return h('td', { class: 'elo' }, `${tens(elo.rating)} ± ${tens(elo.margin)}`, groups.length > 1 && h('small', {}, `Grupo ${groups.indexOf(elo.group) + 1}`))
}

function eloNotes(rivals: History['rivals']): HTMLElement[] {
  return [
    h('p', {}, `El ELO relativo compara solo a los modelos que han jugado aquí: 1500 es la media y no equivale al de Lichess o chess.com. El valor real estará casi siempre dentro del margen (±). Hacen falta ${ELO_MIN_GAMES} partidas contra otros modelos.`),
    ...(shownElos(rivals).some((e) => e.sweep) ? [h('p', {}, 'Si un modelo lo gana o lo pierde todo, su ELO es una estimación prudente: la distancia real puede ser mayor.')] : []),
    ...(shownGroups(rivals).length > 1 ? [h('p', {}, 'Los ELO de grupos distintos no se pueden comparar: esos modelos aún no tienen rivales en común.')] : []),
  ]
}

function rivalTable(rivals: History['rivals']): HTMLElement {
  const groups = shownGroups(rivals)
  return h('table', { class: 'figures figures-rivals' },
    h('thead', {}, h('tr', {}, ...['Modelo', 'Partidas', 'Gana', 'Tablas', 'Pierde', 'ELO relativo', ...COLUMNS.map(([label]) => label), 'Coste total'].map((label) => h('th', { scope: 'col' }, label)))),
    h('tbody', {}, ...rivals.map((r) => h('tr', {},
      h('th', { scope: 'row' }, posterName(r.label), h('small', {}, effort(r))),
      ...[r.games, r.wins, r.draws, r.losses].map((n) => h('td', {}, n)), eloCell(r.elo, groups), ...COLUMNS.map(([, value]) => h('td', {}, value(r))), h('td', {}, dollars(r.cost))))))
}

const RECENT = 5
const when = new Intl.DateTimeFormat('es', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

/** Partidas sueltas, de la más reciente a la más antigua. */
function gameList(played: PlayedGame[]): HTMLElement {
  const list = h('ol', { class: 'games' })
  const act = (label: string, name: string, work: () => Promise<void>) => {
    const button = h('button', { type: 'button', class: 'link', 'aria-label': name, onclick: () => void work().catch(() => { button.textContent = 'No disponible' }) }, label)
    return button
  }
  const row = (game: PlayedGame) => {
    const [white, black] = [posterName(game.white.modelLabel), posterName(game.black.modelLabel)]
    const title = `${white} contra ${black}`
    const result = game.winner === null ? 'Tablas' : `Gana ${game.winner === 'w' ? white : black}`
    const moves = Math.ceil(game.san.length / 2)
    return h('li', {}, h('p', { class: 'games-title' }, title),
      h('p', { class: 'games-detail' }, `${result} ${REASONS[game.reason]}, ${moves === 1 ? '1 jugada' : `${moves} jugadas`}. ${when.format(new Date(game.date))}`),
      h('div', { class: 'games-actions' },
        game.replay && act('Ver repetición', `Ver la repetición de ${title}`, () => watchGame(game.id)),
        act('PGN', `Descargar el PGN de ${title}`, () => downloadGame(game))))
  }
  fill(list, ...played.slice(0, RECENT).map(row))
  if (played.length <= RECENT) return list
  const more = h('button', { type: 'button', class: 'link', onclick: () => { list.append(...played.slice(RECENT).map(row)); more.remove() } }, `Ver las ${played.length} partidas`)
  return h('div', {}, list, more)
}

export function openHistory(): void {
  const body = h('div', { class: 'data-body' }, h('p', { role: 'status' }, 'Leyendo el historial'))
  const dialog = h('dialog', { class: 'data', 'aria-label': 'Historial' },
    h('header', { class: 'data-head' }, h('h2', {}, 'Historial'), h('button', { type: 'button', class: 'link', onclick: () => dialog.close() }, 'Cerrar')), body)
  dialog.addEventListener('close', () => dialog.remove())
  document.body.append(dialog)
  dialog.showModal()
  const load = async () => {
    try {
      const response = await fetch('/api/history')
      if (!response.ok) throw new Error(String(response.status))
      const history = await response.json() as History & { played: PlayedGame[] }
      if (!history.games) { fill(body, h('p', { class: 'data-empty' }, 'Aún no hay partidas acabadas. Juega una, o una serie de diez, y aquí verás quién gana a quién.')); return }
      fill(body,
        h('h3', { class: 'data-title' }, 'Últimas partidas'), gameList(history.played),
        h('h3', { class: 'data-title' }, 'Cara a cara'), ...history.duels.map(duelCard),
        h('h3', { class: 'data-title' }, 'Por modelo'), h('div', { class: 'figures-scroll', tabindex: '0', role: 'group', 'aria-label': 'Datos por modelo' }, rivalTable(history.rivals)),
        h('div', { class: 'data-notes' }, ...eloNotes(history.rivals),
          h('p', {}, 'El mismo modelo con otro esfuerzo cuenta como otro rival. Las tablas valen medio punto. Las partidas que paras tú no cuentan.'),
          h('p', {}, 'El coste es a precio de API. Con una suscripción es orientativo, no un cargo.')))
    } catch {
      fill(body, h('p', { role: 'alert' }, 'No se ha podido leer el historial.'), h('button', { type: 'button', class: 'go go-small', onclick: () => void load() }, 'Reintentar'))
    }
  }
  void load()
}
