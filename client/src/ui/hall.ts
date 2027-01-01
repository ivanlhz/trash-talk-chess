import { tr } from './locale.ts'
import type { History, PlayedGame } from '../../../shared/history.ts'
import { soundButton } from './audio.ts'
import { fill, h, sleep } from './dom.ts'
import { transition } from './transition.ts'

export type Loaded = History & { played: PlayedGame[] }

async function read(): Promise<Loaded> {
  const response = await fetch('/api/history')
  if (!response.ok) throw new Error(String(response.status))
  return await response.json() as Loaded
}

/** Pantalla completa con datos de todas las partidas. `other` es el enlace a su pantalla hermana. */
export function openHall(title: string, other: [label: string, open: () => void], render: (history: Loaded) => (Node | null)[]): void {
  const body = h('div', { class: 'data-body' }, h('p', { role: 'status' }, tr('Leyendo las partidas', 'Loading games')))
  const close = () => transition(() => dialog.close(), true)
  const dialog = h('dialog', { class: 'data hall', 'aria-label': title },
    h('header', { class: 'data-head' }, h('h2', { class: 'wordmark' }, title), soundButton('mute'),
      h('button', { type: 'button', class: 'link', onclick: other[1] }, other[0]), h('button', { type: 'button', class: 'link', onclick: close }, tr('Cerrar', 'Close'))), body)
  dialog.addEventListener('cancel', (event) => { event.preventDefault(); close() })
  dialog.addEventListener('close', () => dialog.remove())

  const paint = async (reading: Promise<Loaded>) => {
    try {
      const history = await reading
      fill(body, ...(history.games ? render(history) : [h('p', { class: 'data-empty' }, tr('Aún no hay partidas acabadas. Juega una, o una serie de diez, y aquí verás quién gana a quién.', 'No completed games yet. Play a game or a series to see who beats whom.'))]))
    } catch (error) {
      console.error('No se pudo pintar el historial:', error)
      fill(body, h('p', { role: 'alert' }, tr('No se han podido leer las partidas.', 'Could not load games.')), h('button', { type: 'button', class: 'go go-small', onclick: () => void paint(read()) }, tr('Reintentar', 'Retry')))
    }
  }
  const reading = read()
  // Se espera un poco a los datos para que el barrido descubra ya la pantalla llena.
  void Promise.race([reading.catch(() => {}), sleep(300)]).then(() => transition(() => {
    for (const open of document.querySelectorAll<HTMLDialogElement>('dialog.data')) open.close()
    document.body.append(dialog)
    dialog.showModal()
    void paint(reading)
  }))
}
