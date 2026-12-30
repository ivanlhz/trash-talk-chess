import { playerStats, totalTokens, type PlayerStats } from '../../../shared/stats.ts'
import type { Color } from '../../../shared/types.ts'
import { soundButton } from './audio.ts'
import { resolveAccents } from './color.ts'
import { fill, h } from './dom.ts'
import { effortIcon } from './effort.ts'
import { openHistory } from './history.ts'
import { amount, costNote, dollars, duration, percent } from './numbers.ts'
import type { MatchState } from './state.ts'
import { effortLabel } from './labels.ts'
import { figurine, posterName } from './texts.ts'

type Row = [label: string, value: (s: PlayerStats) => number | null, format: (n: number | null) => string]
const whole = (n: number | null) => amount(n)
const GROUPS: [string, Row[]][] = [
  ['Juego', [
    ['Precisión', (s) => s.accuracy, percent],
    ['Mejores o brillantes', (s) => s.quality.best + s.quality.brilliant, whole],
    ['Imprecisiones', (s) => s.quality.inaccuracy, whole],
    ['Errores', (s) => s.quality.mistake, whole],
    ['Pifias', (s) => s.quality.blunder, whole],
    ['Intentos ilegales', (s) => s.illegal, whole],
  ]],
  ['Tiempo', [
    ['Total pensando', (s) => s.ms, duration],
    ['Media por jugada', (s) => (s.moves ? s.ms / s.moves : null), duration],
    ['La más lenta', (s) => (s.moves ? s.maxMs : null), duration],
  ]],
  ['Consumo', [
    ['Tokens en total', (s) => s.usage && totalTokens(s.usage), amount],
    ['Entrada nueva', (s) => s.usage && s.usage.input, amount],
    ['Entrada en caché', (s) => s.usage && s.usage.cacheRead + s.usage.cacheWrite, amount],
    ['Salida', (s) => s.usage && s.usage.output, amount],
    ['De ella, razonamiento', (s) => s.usage && s.usage.reasoning, amount],
    ['Coste', (s) => s.usage && s.usage.cost, dollars],
    ['Coste por jugada', (s) => (s.usage?.cost != null && s.moves ? s.usage.cost / s.moves : null), dollars],
  ]],
]

/** Resumen corto que acompaña a cada rival durante la partida. */
export function meter(state: MatchState, color: Color): HTMLElement[] {
  const s = playerStats(state.tally[color])
  const cell = (label: string, value: string, extra = '') => h('div', { class: extra }, h('dt', {}, label), h('dd', {}, value))
  return [
    cell('Tokens', amount(s.usage && totalTokens(s.usage))),
    cell('Coste', dollars(s.usage && s.usage.cost)),
    cell('Precisión', percent(s.accuracy === null ? null : Math.round(s.accuracy)), 'meter-wide'),
    cell('Por jugada', duration(s.moves ? s.ms / s.moves : null), 'meter-wide'),
  ]
}

/** Comparativa de la partida. Devuelve la función que la repinta mientras siga abierta. */
export function openStats(state: MatchState, savePgn: () => void): { refresh(): void } {
  const body = h('div', { class: 'data-body' })
  // Colores propios: en una serie la partida siguiente los cambia de lado.
  const accents = resolveAccents(state.players.w.accent, state.players.b.accent)
  const dialog = h('dialog', { class: 'data', style: `--w:${accents.w};--b:${accents.b}`, 'aria-label': 'Datos de la partida' },
    h('header', { class: 'data-head' }, h('h2', {}, 'Datos de la partida'), soundButton('mute'),
      h('button', { type: 'button', class: 'link', onclick: savePgn }, 'Descargar PGN'),
      h('button', { type: 'button', class: 'link', onclick: openHistory }, 'Historial'),
      h('button', { type: 'button', class: 'link', onclick: () => dialog.close() }, 'Cerrar')),
    body)
  const names = { w: posterName(state.players.w.modelLabel), b: posterName(state.players.b.modelLabel) }
  const chart = timeChart(state, names)

  const table = h('table', { class: 'versus' })
  const paint = () => {
    const [w, b] = [playerStats(state.tally.w), playerStats(state.tally.b)]
    const head = (c: Color) => h('th', { scope: 'col', colspan: 2, class: `versus-${c}` }, names[c], effortIcon(state.players[c].effort), state.players[c].effort && h('small', {}, `Esfuerzo ${effortLabel(state.players[c].effort).toLowerCase()}`))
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
  const notes = [costNote(names.w, w.billing), costNote(names.b, b.billing)]
  fill(body, table, chart.root, h('div', { class: 'data-notes' }, ...[...new Set(notes)].map((n) => h('p', {}, n)),
    h('p', {}, 'La precisión mide cuánta ventaja conserva cada jugada según Stockfish. Los tokens incluyen lo que el programa de cada proveedor añade por su cuenta.')))
  dialog.addEventListener('close', () => dialog.remove())
  dialog.addEventListener('click', (event) => { if (event.target === dialog) dialog.close() })
  document.body.append(dialog)
  paint()
  dialog.showModal()
  return { refresh: () => { if (dialog.open) paint() } }
}

/** Tiempo de cada jugada: blancas hacia arriba, negras hacia abajo, misma escala. */
function timeChart(state: MatchState, names: Record<Color, string>): { root: HTMLElement; paint(): void } {
  const plot = h('div', { class: 'times', tabindex: '0', role: 'group', 'aria-label': 'Tiempo por jugada. Usa las flechas para recorrerlas.' })
  const readout = h('p', { class: 'times-readout', role: 'status' })
  const top = h('span', { class: 'times-top' })
  let chosen = -1
  const count = () => Math.ceil(state.moves.length / 2)
  const choose = (index: number) => {
    chosen = Math.max(0, Math.min(count() - 1, index))
    plot.querySelector('[data-on]')?.removeAttribute('data-on')
    plot.children[chosen]?.setAttribute('data-on', '')
    const said = [state.moves[chosen * 2], state.moves[chosen * 2 + 1]].flatMap((m) => (m ? [h('span', {}, `${names[m.move.color]} `, figurine(m.move.san, m.move.color), ` ${duration(m.move.ms)}`)] : []))
    fill(readout, h('strong', {}, `Jugada ${chosen + 1}`), ...said)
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
    root: h('section', { class: 'times-box' }, h('h3', {}, 'Tiempo por jugada'),
      h('p', { class: 'times-legend' }, h('span', { class: 'key key-w' }, `${names.w}, arriba`), h('span', { class: 'key key-b' }, `${names.b}, abajo`)),
      h('div', { class: 'times-frame' }, top, plot), readout),
    paint() {
      const longest = Math.max(1, ...state.moves.map((m) => m.move.ms))
      top.textContent = state.moves.length ? duration(longest) : ''
      const bar = (index: number, c: Color) => h('span', { class: `times-${c}`, style: `--size:${(state.moves[index]?.move.ms ?? 0) / longest * 100}%` })
      fill(plot, ...Array.from({ length: count() }, (_, i) => h('span', { class: 'times-move' }, bar(i * 2, 'w'), bar(i * 2 + 1, 'b'))))
      if (!count()) fill(readout, 'Todavía no hay jugadas.')
      else if (chosen >= 0) choose(chosen)
      else fill(readout, 'Pasa por encima de una jugada para ver su tiempo.')
    },
  }
}
