import '@fontsource-variable/archivo/wdth.css'
import './style.css'
import { h } from '../client/src/ui/dom.ts'
import { english, tr, switchLanguage } from '../client/src/ui/locale.ts'
import { standings, type summarize } from './results.ts'

type Game = ReturnType<typeof summarize> & { id: string; data: string }
declare const PUBLIC_GAMES: Game[]
const games = PUBLIC_GAMES
const byId = (id: string) => document.getElementById(id)!
if (english) {
  document.documentElement.lang = 'en'
  document.title = 'Trash Talk Chess · AI chess duels'
  for (const el of document.querySelectorAll<HTMLElement>('[data-en]')) el.textContent = el.dataset.en!
  byId('lang').textContent = 'ES'
  byId('lang').title = 'Español'
}
byId('lang').onclick = switchLanguage

const dialog = document.querySelector('dialog')!
const copy = byId('copy')
const copyLabel = copy.textContent
const link = (game: Game) => '#game/' + encodeURIComponent(game.id)
function open(game: Game) {
  byId('duel').textContent = game.w + ' vs ' + game.b
  copy.textContent = copyLabel
  const frame = h('iframe', { title: byId('duel').textContent, src: './watch.html#' + game.data })
  dialog.querySelector('iframe')?.remove()
  dialog.append(frame)
  dialog.showModal()
  frame.focus()
}
copy.onclick = async () => {
  try {
    await navigator.clipboard.writeText(location.href)
    copy.textContent = tr('Copiado', 'Copied')
  } catch { window.prompt(copyLabel!, location.href) }
}
byId('close').onclick = () => dialog.close()
dialog.onclose = () => {
  dialog.querySelector('iframe')?.remove()
  if (location.hash.startsWith('#game/')) history.replaceState(null, '', '#results')
}
function navigate() {
  const game = games.find(g => link(g) === location.hash)
  if (game) open(game)
  else if (dialog.open) dialog.close()
}
window.addEventListener('hashchange', navigate)
byId('featured').onclick = () => { location.hash = link(games[0]!) }

const reasons = {
  judges: tr('Por evaluación', 'Adjudication'), checkmate: tr('Jaque mate', 'Checkmate'),
  time: tr('Tiempo', 'Time'), resign: tr('Abandono', 'Resignation'), repetition: tr('Repetición', 'Repetition'),
  stalemate: tr('Ahogado', 'Stalemate'), material: tr('Material', 'Material'), fifty: tr('Regla de 50', '50 moves'),
  illegal: tr('Ilegales', 'Illegal moves'), silence: tr('Inactividad', 'Inactivity'), stopped: '',
}
function match(game: Game) {
  const score = game.winner === 'w' ? '1 – 0' : game.winner === 'b' ? '0 – 1' : '½ – ½'
  const rival = (color: 'w' | 'b') => h('b', { class: color }, game[color])
  return h('a', { class: 'match', href: link(game) },
    h('span', { class: 'type' }, game.practice ? tr('Práctica', 'Practice') : tr('Duelo IA', 'AI duel')),
    h('span', { class: 'pair' }, rival('w'), h('strong', {}, score), rival('b')),
    h('span', { class: 'meta' }, game.moves + tr(' jugadas · ', ' moves · ') + reasons[game.reason]),
    h('span', { class: 'watch' }, tr('Ver partida', 'Watch game')))
}
function render(table: boolean) {
  byId('games').setAttribute('aria-pressed', String(!table))
  byId('scores').setAttribute('aria-pressed', String(table))
  const rows = byId('rows')
  if (table) {
    const headers = [tr('Rival', 'Player'), tr('Partidas', 'Played'), tr('Victorias', 'Wins'), tr('Tablas', 'Draws'), tr('Puntos', 'Points')]
    rows.replaceChildren(h('table', {},
      h('thead', {}, h('tr', {}, ...headers.map(label => h('th', {}, label)))),
      h('tbody', {}, ...standings(games).map(p => h('tr', {},
        h('th', { scope: 'row' }, p.name), ...[p.played, p.wins, p.draws, p.points].map(n => h('td', {}, n)))))))
  } else rows.replaceChildren(...games.map(match))
  byId('note').textContent = table
    ? tr('Solo cuentan las partidas publicadas. Una victoria vale un punto y las tablas, medio.', 'Published games only. One point for a win and half a point for a draw.')
    : tr('Las partidas de práctica enfrentan niveles de Stockfish con frases predefinidas. Al llegar al límite de jugadas decide la evaluación.', 'Practice games use Stockfish levels and scripted banter. The evaluation decides the result at the move limit.')
}
byId('games').onclick = () => render(false)
byId('scores').onclick = () => render(true)
render(false)
navigate()
