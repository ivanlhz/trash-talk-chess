import '@fontsource-variable/archivo/wdth.css'
import './ui/styles/base.css'
import './ui/styles/setup.css'
import './ui/styles/match.css'
import './ui/styles/data.css'
import { createBoard } from './board/index.ts'
import { Connection } from './ui/connection.ts'
import { h } from './ui/dom.ts'
import { onWatch } from './ui/games.ts'
import { MatchView } from './ui/match.ts'
import { SetupView } from './ui/setup.ts'
import { Territory } from './ui/territory.ts'

const app = document.getElementById('app')!
const offline = h('p', { class: 'offline', role: 'alert', hidden: true }, 'Sin conexión con el árbitro. Reintentando.')
document.body.append(offline)

const territory = new Territory(document.getElementById('territory') as HTMLCanvasElement)
const match = new MatchView(territory, createBoard, () => showSetup())
const setup = new SetupView(territory, (invites) => match.setInvites(invites))

function show(view: 'setup' | 'match'): void {
  document.body.dataset.view = view
  const root = view === 'setup' ? setup.root : match.root
  if (!root.isConnected) app.replaceChildren(root)
}
function showSetup(): void {
  match.clear()
  show('setup')
  void setup.show()
}

onWatch((events) => {
  show('match')
  match.replay(events, () => { showSetup(); connection.refresh() })
})

let offlineTimer = 0

// Los nombres se ajustan midiendo la letra: hay que tenerla cargada antes de pintar.
await Promise.race([document.fonts.load('900 100px "Archivo Variable"'), new Promise((resolve) => setTimeout(resolve, 1500))])

const connection = new Connection((message) => {
  // El directo sigue su curso en el árbitro; al salir de la repetición se recupera.
  if (match.replaying) return
  if (message.kind === 'snapshot') {
    if (!message.events.length) { if (match.active || !document.body.dataset.view) showSetup(); return }
    // Tras pulsar «Nuevo duelo», un corte de red no debe devolver a la partida acabada.
    if (document.body.dataset.view === 'setup' && message.events.some((e) => e.type === 'end')) return
    show('match')
    match.load(message.events, message.invites, message.now, message.series)
  } else if (message.kind === 'reset') {
    match.clear()
    match.setInvites(message.invites)
    match.setSeries(message.series)
    show('match')
  } else if (message.kind === 'series') match.setSeries(message.series)
  else match.push(message.event)
}, (online) => {
  clearTimeout(offlineTimer)
  if (online) offline.hidden = true
  else offlineTimer = window.setTimeout(() => { offline.hidden = false }, 1200)
})
