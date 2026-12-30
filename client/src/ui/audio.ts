import { h } from './dom.ts'
import { Sound } from './sound.ts'

/** El sonido de toda la aplicación: música y efectos. */
export const sound = new Sound()

/** La pantalla que no se ve guarda su botón fuera del documento: por eso se apuntan todos, sin retener los de pantallas cerradas. */
let buttons: WeakRef<HTMLButtonElement>[] = []
const mark = () => { for (const ref of buttons) ref.deref()?.setAttribute('aria-pressed', String(sound.on)) }

/** El mismo botón en todas las pantallas: apaga y enciende todo a la vez. */
export function soundButton(kind: string): HTMLButtonElement {
  const button = h('button', {
    type: 'button', class: `sound ${kind}`, 'data-quiet': true, 'aria-label': 'Música y sonidos', title: 'Música y sonidos', 'aria-pressed': String(sound.on),
    onclick: () => { sound.toggle(); mark() },
  }, '♪')
  buttons = [...buttons.filter((ref) => ref.deref()), new WeakRef(button)]
  return button
}
