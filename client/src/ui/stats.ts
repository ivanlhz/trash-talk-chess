import { spectator } from './share.ts'
import { tr } from './locale.ts'
import { playerStats, totalTokens, type PlayerStats } from '../../../shared/stats.ts'
import type { Color } from '../../../shared/types.ts'
import { soundButton } from './audio.ts'
import { resolveAccents } from './color.ts'
import { fill, h } from './dom.ts'
import { effortIcon } from './effort.ts'
import { openHistory } from './history.ts'
import { amount, jointCost, costNote, dollars, duration, percent } from './numbers.ts'
import type { MatchState } from './state.ts'
import { effortLabel } from './labels.ts'
import { figurine, posterName } from './texts.ts'

type Row = [label: string, value: (s: PlayerStats) => number | null, format: (n: number | null) => string]
const whole = (n: number | null) => amount(n)
const GROUPS: [string, Row[]][] = [
  [tr('Juego', 'Play'), [
    [tr('Precisión', 'Accuracy'), (s) => s.accuracy, percent],
    [tr('Mejores o brillantes', 'Best or brilliant'), (s) => s.quality.best + s.quality.brilliant, whole],
    [tr('Imprecisiones', 'Inaccuracies'), (s) => s.quality.inaccuracy, whole],
    [tr('Errores', 'Mistakes'), (s) => s.quality.mistake, whole],
    [tr('Pifias', 'Blunders'), (s) => s.quality.blunder, whole],
    [tr('Intentos ilegales', 'Illegal attempts'), (s) => s.illegal, whole],
  ]],
  [tr('Tiempo', 'Time'), [
    [tr('Total pensando', 'Total thinking time'), (s) => s.ms, duration],
    [tr('Media por jugada', 'Average per move'), (s) => (s.moves ? s.ms / s.moves : null), duration],
    [tr('La más lenta', 'Slowest move'), (s) => (s.moves ? s.maxMs : null), duration],
  ]],
  [tr('Consumo', 'Usage'), [
    [tr('Tokens en total', 'Total tokens'), (s) => s.usage && totalTokens(s.usage), amount],
    [tr('Entrada nueva', 'Fresh input'), (s) => s.usage && s.usage.input, amount],
    [tr('Entrada en caché', 'Cached input'), (s) => s.usage && s.usage.cacheRead + s.usage.cacheWrite, amount],
    [tr('Salida', 'Output'), (s) => s.usage && s.usage.output, amount],
    [tr('De ella, razonamiento', 'Including reasoning'), (s) => s.usage && s.usage.reasoning, amount],
    [tr('Coste', 'Cost'), (s) => s.usage && s.usage.cost, dollars],
    [tr('Coste por jugada', 'Cost per move'), (s) => (s.usage?.cost != null && s.moves ? s.usage.cost / s.moves : null), dollars],
  ]],
]

/** Resumen corto que acompaña a cada rival durante la partida. */
export function meter(state: MatchState, color: Color): HTMLElement[] {
  const s = playerStats(state.tally[color])
  const cell = (label: string, value: string, extra = '') => h('div', { class: extra }, h('dt', {}, label), h('dd', {}, value))
  return [
    cell('Tokens', amount(s.usage && totalTokens(s.usage))),
    cell(tr('Coste', 'Cost'), dollars(s.usage && s.usage.cost)),
    cell(tr('Precisión', 'Accuracy'), percent(s.accuracy === null ? null : Math.round(s.accuracy)), 'meter-wide'),
    cell(tr('Por jugada', 'Per move'), duration(s.moves ? s.ms / s.moves : null), 'meter-wide'),
  ]
}

/** Comparativa de la partida. Devuelve la función que la repinta mientras siga abierta. */
export function openStats(state: MatchState, savePgn: () => void): { refresh(): void } {
  const body = h('div', { class: 'data-body' })
  // Colores propios: en una serie la partida siguiente los cambia de lado.
  const accents = resolveAccents(state.players.w.accent, state.players.b.accent)
  const dialog = h('dialog', { class: 'data', style: `--w:${accents.w};--b:${accents.b}`, 'aria-label': tr('Datos de la partida', 'Game stats') },
    h('header', { class: 'data-head' }, h('h2', {}, tr('Datos de la partida', 'Game stats')), soundButton('mute'),
      h('button', { type: 'button', class: 'link', onclick: savePgn }, tr('Descargar PGN', 'Download PGN')),
      !spectator && h('button', { type: 'button', class: 'link', onclick: openHistory }, tr('Historial', 'History')),
      h('button', { type: 'button', class: 'link', onclick: () => dialog.close() }, tr('Cerrar', 'Close'))),
    body)
  const names = { w: posterName(state.players.w.modelLabel), b: posterName(state.players.b.modelLabel) }
  const chart = timeChart(state, names)

  const table = h('table', { class: 'versus' })
  const paint = () => {
    const [w, b] = [playerStats(state.tally.w), playerStats(state.tally.b)]
    const head = (c: Color) => h('th', { scope: 'col', colspan: 2, class: `versus-${c}` }, names[c], effortIcon(state.players[c].effort), state.players[c].effort && h('small', {}, tr(`Esfuerzo ${effortLabel(state.players[c].effort).toLowerCase()}`, `Effort ${effortLabel(state.players[c].effort).toLowerCase()}`)))
    const bar = (value: number | null, top: number, c: Color) => h('td', { class: `versus-bar versus-${c}`, 'aria-hidden': 'true' }, h('span', { style: `width:${value && top ? value / top * 100 : 0}%` }))
    fill(table, h('thead', {}, h('tr', {}, head('w'), h('td', {}), head('b'))),
      ...GROUPS.map(([title, rows]) => h('tbody', {}, h('tr', { class: 'versus-group' }, h('th', { scope: 'rowgroup', colspan: 5 }, title)),
        ...rows.map(([label, value, format]) => {
          const [x, y] = [value(w), value(b)]
          const top = Math.max(x ?? 0, y ?? 0)
          return h('tr', {}, h('td', { class: 'versus-value' }, format(x)), bar(x, top, 'w'), h('th', { scope: 'row' }, label), bar(y, top, 'b'), h('td', { class: 'versus-value' }, format(y)))
        }))))
    chart.paint()
  }
  const { w, b } = state.players
  const notes = spectator ? [] : [costNote(names.w, w.billing), costNote(names.b, b.billing)]
  const totals = document.body.hasAttribute('data-totals')
  fill(body, totals && h('p', { class: 'data-notes' }, tr('Partida completa · Coste estimado ', 'Full game · Estimated cost '),
    jointCost([state.tally.w.usage?.cost ?? null, state.tally.b.usage?.cost ?? null]),
    tr(' · En suscripciones se muestra el equivalente por API.', ' · Subscription costs are API equivalents.')),
    table, !document.body.hasAttribute('data-moves-only') && chart.root, h('div', { class: 'data-notes' }, ...[...new Set(notes)].map((n) => h('p', {}, n)),
    h('p', {}, tr('La precisión mide cuánta ventaja conserva cada jugada según Stockfish. Los tokens incluyen lo que el programa de cada proveedor añade por su cuenta.', 'Accuracy measures the advantage retained after each move according to Stockfish. Token counts include provider overhead.'))))
  dialog.addEventListener('close', () => dialog.remove())
  dialog.addEventListener('click', (event) => { if (event.target === dialog) dialog.close() })
  document.body.append(dialog)
  paint()
  dialog.showModal()
  return { refresh: () => { if (dialog.open) paint() } }
}

/** Tiempo de cada jugada: blancas hacia arriba, negras hacia abajo, misma escala. */
function timeChart(state: MatchState, names: Record<Color, string>): { root: HTMLElement; paint(): void } {
  const plot = h('div', { class: 'times', tabindex: '0', role: 'group', 'aria-label': tr('Tiempo por jugada. Usa las flechas para recorrerlas.', 'Time per move. Use arrow keys to navigate.') })
  const readout = h('p', { class: 'times-readout', role: 'status' })
  const top = h('span', { class: 'times-top' })
  let chosen = -1
  const count = () => Math.ceil(state.moves.length / 2)
  const choose = (index: number) => {
    chosen = Math.max(0, Math.min(count() - 1, index))
    plot.querySelector('[data-on]')?.removeAttribute('data-on')
    plot.children[chosen]?.setAttribute('data-on', '')
    const said = [state.moves[chosen * 2], state.moves[chosen * 2 + 1]].flatMap((m) => (m ? [h('span', {}, `${names[m.move.color]} `, figurine(m.move.san, m.move.color), ` ${duration(m.move.ms)}`)] : []))
    fill(readout, h('strong', {}, tr(`${tr('Jugada ', 'Move ')}${chosen + 1}`, `Move ${chosen + 1}`)), ...said)
  }
  plot.addEventListener('pointermove', (event) => {
    const column = (event.target as HTMLElement).closest('.times-move')
    if (column) choose([...plot.children].indexOf(column))
  })
  plot.addEventListener('keydown', (event) => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key]
    if (step && count()) { event.preventDefault(); choose(chosen + step) }
  })
  return {
    root: h('section', { class: 'times-box' }, h('h3', {}, tr('Tiempo por jugada', 'Time per move')),
      h('p', { class: 'times-legend' }, h('span', { class: 'key key-w' }, tr(`${names.w}, arriba`, `${names.w}, above`)), h('span', { class: 'key key-b' }, tr(`${names.b}, abajo`, `${names.b}, below`))),
      h('div', { class: 'times-frame' }, top, plot), readout),
    paint() {
      const longest = Math.max(1, ...state.moves.map((m) => m.move.ms))
      top.textContent = state.moves.length ? duration(longest) : ''
      const bar = (index: number, c: Color) => h('span', { class: `times-${c}`, style: `--size:${(state.moves[index]?.move.ms ?? 0) / longest * 100}%` })
      fill(plot, ...Array.from({ length: count() }, (_, i) => h('span', { class: 'times-move' }, bar(i * 2, 'w'), bar(i * 2 + 1, 'b'))))
      if (!count()) fill(readout, tr('Todavía no hay jugadas.', 'No moves yet.'))
      else if (chosen >= 0) choose(chosen)
      else fill(readout, tr('Pasa por encima de una jugada para ver su tiempo.', 'Hover over a move to see its time.'))
    },
  }
}
