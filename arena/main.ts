import { jointCost } from '../client/src/ui/numbers.ts'
import '@fontsource-variable/archivo/wdth.css'
import './style.css'
import { h } from '../client/src/ui/dom.ts'
import { english, tr, switchLanguage } from '../client/src/ui/locale.ts'
import { standings, type Result } from './results.ts'

type Game = Result & { replay: boolean; movesOnly: boolean; costs?: (number | null)[] | null }
declare const PUBLIC_GAMES: Game[]
declare const PUBLIC_DEMO: Game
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
const embedded = document.getElementById('offline')
const archive = embedded ? JSON.parse(embedded.textContent!) as {
  viewer: string; files: Record<string, string>
} : null
copy.hidden = !!archive
const link = (game: Game) => '#game/' + encodeURIComponent(game.id)
async function open(game: Game) {
  byId('duel').textContent = game.w + ' vs ' + game.b
  copy.textContent = copyLabel
  const loading = h('p', { class: 'loading', role: 'status' }, tr('Cargando partida…', 'Loading game…'))
  dialog.querySelector('iframe, .loading')?.remove()
  dialog.append(loading)
  if (!dialog.open) dialog.showModal()
  try {
    if (archive) {
      const data = archive.files[game.id + '.txt']
      if (!data || !/^[\w-]+$/.test(data)) throw Error()
      const stats = archive.files[game.id + '.json'] ?? ''
      const srcdoc = archive.viewer.replace('data-replay=""', () =>
        'data-replay="' + data + '" data-totals="' + encodeURIComponent(stats) + '"' + (game.movesOnly ? ' data-legacy' : ''))
      const frame = h('iframe', { title: byId('duel').textContent, srcdoc })
      loading.replaceWith(frame)
      frame.focus()
      return
    }
    const response = await fetch('./resultados/' + game.id + '.txt')
    if (!response.ok) throw Error()
    const data = (await response.text()).trim()
    if (!/^[\w-]+$/.test(data)) throw Error()
    if (!loading.isConnected || !dialog.open) return
    const url = new URL('./watch.html', location.href)
    if (game.movesOnly) url.searchParams.set('moves', '1')
    if (game.costs) url.searchParams.set('stats', game.id)
    url.hash = data
    const frame = h('iframe', { title: byId('duel').textContent, src: url.href })
    loading.replaceWith(frame)
    frame.focus()
  } catch {
    loading.replaceChildren(tr('No se pudo abrir la partida. ', 'Could not load game. '),
      h('button', { onclick: () => open(game) }, tr('Reintentar', 'Retry')))
  }
}
copy.onclick = async () => {
  try {
    await navigator.clipboard.writeText(location.href)
    copy.textContent = tr('Copiado', 'Copied')
  } catch { window.prompt(copyLabel!, location.href) }
}
byId('close').onclick = closePlayer
dialog.oncancel = event => { event.preventDefault(); closePlayer() }
function closePlayer() {
  dialog.close()
  dialog.querySelector('iframe, .loading')?.remove()
  if (location.hash.startsWith('#game/')) history.replaceState(null, '', '#results')
}
function navigate() {
  const game = [PUBLIC_DEMO, ...games].find(g => link(g) === location.hash)
  if (game?.replay) open(game)
  else if (dialog.open) closePlayer()
}
window.addEventListener('hashchange', navigate)
const featured = games.find(g => g.replay)
if (!featured) byId('featured').textContent = tr('Ver duelo de Gemini', 'Watch Gemini duel')
byId('featured').onclick = () => { location.hash = link(featured ?? PUBLIC_DEMO) }

const reasons = {
  judges: tr('Por evaluación', 'Adjudication'), checkmate: tr('Jaque mate', 'Checkmate'),
  time: tr('Tiempo', 'Time'), resign: tr('Abandono', 'Resignation'), repetition: tr('Repetición', 'Repetition'),
  stalemate: tr('Ahogado', 'Stalemate'), material: tr('Material', 'Material'), fifty: tr('Regla de 50', '50 moves'),
  illegal: tr('Ilegales', 'Illegal moves'), silence: tr('Inactividad', 'Inactivity'), stopped: '',
}
function match(game: Game) {
  const score = game.winner === 'w' ? '1 – 0' : game.winner === 'b' ? '0 – 1' : '½ – ½'
  const rival = (color: 'w' | 'b') => {
    const [label, effort] = game[color].split(' · ')
    return h('b', { class: color }, label, effort && h('small', {}, effort))
  }
  const date = game.id.slice(6,8) + '/' + game.id.slice(4,6) + '/' + game.id.slice(0,4)
  return h(game.replay ? 'a' : 'div', { class: 'match', href: game.replay ? link(game) : undefined },
    h('span', { class: 'type' }, date, game.movesOnly && h('small', {}, tr('Solo jugadas', 'Moves only'))),
    h('span', { class: 'pair' }, rival('w'), h('strong', {}, score), rival('b')),
    h('span', { class: 'meta' }, game.moves + tr(' jugadas · ', ' moves · ') + reasons[game.reason],
      game.costs && h('strong', { class: 'price' }, tr('Coste estimado ', 'Estimated cost ') + jointCost(game.costs))),
    game.replay ? h('span', { class: 'watch' }, tr('Ver partida', 'Watch game')) : h('span', { class: 'outcome' }, game.winner === 'w' ? tr('Ganan blancas', 'White wins') : game.winner === 'b' ? tr('Ganan negras', 'Black wins') : tr('Tablas', 'Draw')))
}
const filter = byId('rival') as HTMLSelectElement
const showMore = byId('more')
const batch = 10
let shown = batch
filter.append(h('option', { value: '' }, tr('Todos los rivales', 'All players')),
  ...standings(games).map(p => h('option', { value: p.name }, p.name)))
filter.onchange = () => { shown = batch; render(false) }
showMore.onclick = () => { shown += batch; render(false); byId('rows').children[shown - batch]?.scrollIntoView({ block: 'nearest' }) }
function render(table: boolean) {
  filter.hidden = table
  const selected = table || !filter.value ? games : games.filter(g => g.w === filter.value || g.b === filter.value)
  byId('total').textContent = selected.length + (selected.length === 1 ? tr(' partida', ' game') : tr(' partidas', ' games'))
  showMore.hidden = table || selected.length <= shown
  byId('games').setAttribute('aria-pressed', String(!table))
  byId('scores').setAttribute('aria-pressed', String(table))
  const rows = byId('rows')
  if (table) {
    const headers = [tr('Rival', 'Player'), tr('Partidas', 'Played'), tr('Victorias', 'Wins'), tr('Tablas', 'Draws'), tr('Puntos', 'Points')]
    rows.replaceChildren(h('table', {},
      h('thead', {}, h('tr', {}, ...headers.map(label => h('th', {}, label)))),
      h('tbody', {}, ...standings(games).map(p => h('tr', {},
        h('th', { scope: 'row' }, p.name), ...[p.played, p.wins, p.draws, p.points].map(n => h('td', {}, n)))))))
  } else rows.replaceChildren(...selected.slice(0, shown).map(match))
  byId('note').textContent = table
    ? tr('Solo cuentan las partidas publicadas. Una victoria vale un punto y las tablas, medio.', 'Published games only. One point for a win and half a point for a draw.')
    : tr('Blancas a la izquierda y negras a la derecha. Cada nivel de esfuerzo cuenta por separado.', 'White on the left and Black on the right. Effort levels are ranked separately.')
}
byId('games').onclick = () => render(false)
byId('scores').onclick = () => render(true)
render(false)
navigate()
