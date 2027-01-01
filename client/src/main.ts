import type { PublicStats } from '../../shared/publicStats.ts'
import { spectator } from './ui/share.ts'
import { unpack } from '../../shared/spectator.ts'
import { switchLanguage } from './ui/locale.ts'
import { tr } from './ui/locale.ts'
import '@fontsource-variable/archivo/wdth.css'
import './ui/styles/base.css'
import './ui/styles/setup.css'
import './ui/styles/match.css'
import './ui/styles/data.css'
import { createBoard } from './board/index.ts'
import { Connection, type Message } from './ui/connection.ts'
import { h } from './ui/dom.ts'
import { closePanels, onRematch, onWatch } from './ui/games.ts'
import { Inbox } from './ui/inbox.ts'
import { MatchView } from './ui/match.ts'
import { SetupView } from './ui/setup.ts'
import { transition } from './ui/transition.ts'
import { Territory } from './ui/territory.ts'

document.documentElement.lang = tr('es', 'en')
const app = document.getElementById('app')!
const offline = h('p', { class: 'offline', role: 'alert', hidden: true }, tr('Sin conexión con el árbitro. Reintentando.', 'Referee offline. Reconnecting.'))
document.body.append(offline)

const territory = new Territory(document.getElementById('territory') as HTMLCanvasElement)
const match = new MatchView(territory, createBoard, () => showSetup())
const setup = new SetupView(territory, (invites) => match.setInvites(invites))

function show(view: 'setup' | 'match'): void {
  document.body.dataset.view = view
  const root = view === 'setup' ? setup.root : match.root
  if (!root.isConnected) app.replaceChildren(root)
}

const inbox = new Inbox<Message>(receive)
const go = (change: () => void, back = false): void => transition(inbox.hold(change), back)

function showSetup(): void {
  const change = () => {
    match.clear()
    show('setup')
    void setup.show()
  }
  // La primera pantalla no viene de ninguna otra.
  if (document.body.dataset.view) go(change, true)
  else change()
}

onWatch((events) => go(() => {
  closePanels()
  show('match')
  match.replay(events, () => { showSetup(); connection?.refresh() })
}))

// Empezar otra partida cortaría la que haya en marcha, o la serie.
let started = false
let over = false
let seriesNext = false
/** Partida del directo. */
let live: string | null = null
onRematch({
  ready: () => !started || (over && !seriesNext),
  go(white, black) {
    closePanels()
    setup.prepare(white, black)
    if (match.replaying) match.exitReplay()
    else showSetup()
  },
})

let offlineTimer = 0

// Los nombres se ajustan midiendo la letra: hay que tenerla cargada antes de pintar.
await Promise.race([document.fonts.load('900 100px "Archivo Variable"'), new Promise((resolve) => setTimeout(resolve, 1500))])

function receive(message: Message): void {
  if (message.kind === 'snapshot') { started = message.events.length > 0; over = message.events.some((e) => e.type === 'end') }
  else if (message.kind === 'reset') { started = true; over = false }
  else if (message.kind === 'event' && message.event.type === 'end') over = true
  for (const event of message.kind === 'snapshot' ? message.events.slice(0, 1) : message.kind === 'event' ? [message.event] : []) if (event.type === 'start') live = event.id
  if (message.kind !== 'event') seriesNext = message.series.next
  // El directo sigue su curso en el árbitro; al salir de la repetición se recupera.
  if (match.replaying) {
    if (message.kind === 'event' && message.event.type === 'usage' && match.replayed === live) match.late(message.event)
    return
  }
  if (message.kind === 'snapshot') {
    if (!message.events.length) { if (match.active || !document.body.dataset.view) showSetup(); return }
    // Tras pulsar «Nuevo duelo», un corte de red no debe devolver a la partida acabada.
    if (document.body.dataset.view === 'setup' && message.events.some((e) => e.type === 'end')) return
    const load = () => { show('match'); match.load(message.events, message.invites, message.now, message.series) }
    if (document.body.dataset.view === 'setup') go(load)
    else load()
  } else if (message.kind === 'reset') {
    go(() => {
      match.clear()
      match.setInvites(message.invites)
      match.setSeries(message.series)
      show('match')
    })
  } else if (message.kind === 'series') match.setSeries(message.series)
  else match.push(message.event)
}

if (spectator) {
  if (document.documentElement.hasAttribute('data-legacy') || new URLSearchParams(location.search).has('moves')) document.body.dataset.movesOnly = ''
  try {
    const events = await unpack(document.documentElement.dataset.replay || location.hash.slice(1))
    const id = new URLSearchParams(location.search).get('stats')
    const embedded = document.documentElement.dataset.totals
    let totals: PublicStats | undefined = embedded ? JSON.parse(decodeURIComponent(embedded)) : undefined
    if (id && /^\d{14}-[a-f0-9]{4}$/.test(id)) {
      const response = await fetch('./resultados/' + id + '.json')
      if (response.ok) totals = await response.json() as PublicStats
    }
    show('match')
    match.replay(events, () => location.reload(), totals)
  } catch {
    app.replaceChildren(h('div', { class: 'loading', role: 'alert' }, h('p', { class: 'wordmark' }, 'Trash Talk Chess'),
      h('p', { class: 'loading-text' }, tr('Abre un enlace de partida válido.', 'Open a valid game link.')),
      h('button', { class: 'go', onclick: switchLanguage }, tr('EN', 'ES'))))
  }
}

const connection = spectator ? null : new Connection(inbox.receive, (online) => {
  clearTimeout(offlineTimer)
  if (online) offline.hidden = true
  else offlineTimer = window.setTimeout(() => { offline.hidden = false }, 1200)
})
