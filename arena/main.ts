import { jointCost } from '../client/src/ui/numbers.ts'
import '@fontsource-variable/archivo/wdth.css'
import './style.css'
import { h } from '../client/src/ui/dom.ts'
import { english, tr, switchLanguage } from '../client/src/ui/locale.ts'
import { accepts, duels, model, standings, type Result } from './results.ts'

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
  byId('duel').textContent = tr('Blancas · ', 'White · ') + game.w + tr(' vs Negras · ', ' vs Black · ') + game.b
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
    return h('b', { class: color }, h('small', {class:'side'}, color === 'w' ? tr('Blancas','White') : tr('Negras','Black')), label, effort && h('small', {}, effort))
  }
  const date = game.id.slice(6,8) + '/' + game.id.slice(4,6) + '/' + game.id.slice(0,4)
  return h(game.replay ? 'a' : 'div', { class: 'match', href: game.replay ? link(game) : undefined },
    h('span', { class: 'type' }, date, game.movesOnly && h('small', {}, tr('Solo jugadas', 'Moves only'))),
    h('span', { class: 'pair' }, rival('w'), h('strong', {}, score), rival('b')),
    h('span', { class: 'meta' }, game.moves + tr(' jugadas · ', ' moves · ') + reasons[game.reason],
      game.costs && h('strong', { class: 'price' }, tr('Coste estimado ', 'Estimated cost ') + jointCost(game.costs))),
    game.replay ? h('span', { class: 'watch' }, tr('Ver partida', 'Watch game')) : h('span', { class: 'outcome' }, game.winner === 'w' ? tr('Ganan blancas', 'White wins') : game.winner === 'b' ? tr('Ganan negras', 'Black wins') : tr('Tablas', 'Draw')))
}
const query = byId('query') as HTMLInputElement
query.placeholder = tr('Buscar modelos o duelos', 'Search players or duels')
query.setAttribute('aria-label', query.placeholder)
function select(id: string, title: string, choices: Record<string,string>) {
  const el = byId(id) as HTMLSelectElement
  el.setAttribute('aria-label', title)
  el.append(h('option', {value:''}, title), ...Object.entries(choices).map(([value,label]) => h('option',{value},label)))
  return el
}
const labels = games.flatMap(g => [g.w, g.b])
const options = (values: string[]) => Object.fromEntries([...new Set(values)].filter(Boolean).sort().map(v => [v,v]))
const rival = select('rival', tr('Todos los modelos','All models'), options(labels.map(model)))
const effort = select('effort', tr('Esfuerzo','Effort'), options(labels.map(l => l.split(' · ')[1] ?? '')))
const outcome = select('outcome', tr('Resultado','Result'), {w:tr('Ganan blancas','White wins'),b:tr('Ganan negras','Black wins'),draw:tr('Tablas','Draw')})
const reason = select('reason', tr('Tipo de final','Ending'), Object.fromEntries(Object.entries(reasons).filter(([key]) => games.some(g => g.reason === key))))
const inputs = [query,rival,effort,outcome,reason]
const rows = byId('rows')
const more = byId('more')
const tabs = ['duels','games','models','charts','scores']
let tab = 'duels'
let shown = 10

function bar(label: string, n: number, max: number, value: string) {
  return h('div',{class:'barline'},h('span',{},label),
    h('div',{class:'track'},h('i',{style:'width:' + (max ? n/max*100 : 0) + '%'})),h('b',{},value))
}
function charts(list: Game[]) {
  const endings = Object.entries(reasons).map(([key,label]) => ({label,n:list.filter(g => g.reason === key).length})).filter(x => x.n).sort((a,b) => b.n-a.n)
  const panel = (title: string, ...items: HTMLElement[]) => h('section',{},h('h3',{},title),...items)
  const white = list.filter(g => g.winner === 'w').length
  const black = list.filter(g => g.winner === 'b').length
  return h('div',{class:'plots'},
    panel(tr('Resultados','Results'), ...[white, list.length-white-black, black].map((n,i) =>
      bar([tr('Blancas','White'),tr('Tablas','Draws'),tr('Negras','Black')][i]!,n,list.length,n + ' · ' + Math.round(100*n/list.length) + '%'))),
    panel(tr('Tipo de final','Ending'), ...endings.map(e => bar(e.label,e.n,list.length,String(e.n)))))
}
function render() {
  const selected = games.filter(g => accepts(g,query.value,rival.value,effort.value,outcome.value) && (!reason.value || g.reason === reason.value))
  const ranking = standings(selected.map(g => ({w:model(g.w),b:model(g.b),winner:g.winner})))
  byId('total').textContent = selected.length + tr(' de ',' of ') + games.length + tr(' partidas',' games')
  byId('reset').hidden = !inputs.some(el => el.value)
  more.hidden = tab !== 'games' || selected.length <= shown
  for (const id of tabs) byId(id).setAttribute('aria-pressed',String(tab === id))
  byId('note').textContent = tab === 'duels' ? tr('Cada duelo reúne los mismos modelos y esfuerzos, aunque cambien de color.', 'Each duel combines the same models and efforts across both colors.') :
    tab === 'games' ? tr('Blancas a la izquierda y negras a la derecha.','White on the left and Black on the right.') :
    tab === 'models' ? tr('Cada duelo aparece en los dos modelos. Abre un modelo para ver sus partidas.','Each duel appears under both players. Expand a model to see games.') :
    tab === 'scores' ? tr('Se agrupan los niveles de esfuerzo. Victoria = 1 punto. Tablas = ½ punto.','Effort levels are combined. Win = 1 point. Draw = ½ point.') :
    tr('Porcentajes sobre las partidas filtradas.','Percentages of filtered games.')
  if (!selected.length) {
    rows.replaceChildren(h('p',{class:'empty'},tr('No hay partidas con esos filtros.','No games match these filters.')))
    return
  }
  if (tab === 'charts') rows.replaceChildren(charts(selected))
  else if (tab === 'duels') {
    const groups = duels(selected)
    byId('total').textContent += ' · ' + groups.length + (groups.length === 1 ? tr(' duelo',' duel') : tr(' duelos',' duels'))
    rows.replaceChildren(...groups.map(group => {
      const {w,b} = group[0]!
      const draws = group.filter(g => !g.winner).length
      const wins = group.filter(g => g.winner && (w === b ? g.winner === 'w' : g[g.winner] === w)).length
      const player = (name:string, count:number, side:string) => {
        const [label, level] = name.split(' · ')
        return h('div',{},h('b',{},label),h('small',{},[level,w === b && side].filter(Boolean).join(' · ')),
          h('span',{},count + (count === 1 ? tr(' victoria',' win') : tr(' victorias',' wins'))))
      }
      const details = h('details',{class:'series'},h('summary',{},
        player(w,wins,tr('Blancas','White')),
        h('div',{},h('strong',{},group.length + (group.length === 1 ? tr(' partida',' game') : tr(' partidas',' games'))),
          h('span',{},draws + tr(' tablas', draws === 1 ? ' draw' : ' draws'))),
        player(b,group.length-wins-draws,tr('Negras','Black'))))
      details.ontoggle = () => { if (details.open && details.children.length === 1) details.append(...group.map(match)) }
      return details
    }))
  } else if (tab === 'models') {
    rows.replaceChildren(...ranking.sort((a,b) => b.played-a.played).map(p => {
      const group = selected.filter(g => model(g.w) === p.name || model(g.b) === p.name)
      const details = h('details',{},h('summary',{},h('b',{},p.name),
        h('span',{},group.length + tr(' partidas',' games')),
        h('span',{},p.wins + tr(' victorias',' wins') + ' · ' + p.draws + tr(' tablas',' draws'))))
      details.ontoggle = () => { if (details.open && details.children.length === 1) details.append(...group.map(match)) }
      return details
    }))
  } else if (tab === 'scores') {
    const headers = [tr('Modelo','Model'),tr('Partidas','Played'),tr('Victorias','Wins'),tr('Tablas','Draws'),tr('Puntos','Points')]
    rows.replaceChildren(h('table',{},
      h('thead',{},h('tr',{},...headers.map(label => h('th',{},label)))),
      h('tbody',{},...ranking.map(p => h('tr',{},h('th',{scope:'row'},p.name),...[p.played,p.wins,p.draws,p.points].map(n => h('td',{},n)))))))
  } else rows.replaceChildren(...selected.slice(0,shown).map(match))
}
function refresh() { shown = 10; render() }
for (const id of tabs) byId(id).onclick = () => { tab = id; refresh() }
for (const el of inputs) el.oninput = refresh
byId('reset').onclick = () => { for (const el of inputs) el.value = ''; refresh(); query.focus() }
more.onclick = () => { shown += 10; render(); (rows.children[shown-10] as HTMLElement)?.focus() }
render()
navigate()
