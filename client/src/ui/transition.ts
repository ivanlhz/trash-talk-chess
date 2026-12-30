import { sound } from './audio.ts'
import { reducedMotion } from './dom.ts'

/**
 * Cambia de pantalla con un barrido. `change` se ejecuta siempre, y en orden, pero puede tardar
 * un fotograma: el navegador fotografía antes la pantalla que se va.
 */
export function transition(change: () => void, back = false): void {
  if (!document.startViewTransition || reducedMotion.matches || document.hidden) { change(); return }
  document.documentElement.dataset.sweep = back ? 'back' : 'forward'
  sound.play('swoosh')
  const { ready, finished } = document.startViewTransition(change)
  // Otra transición puede cortar esta: no es un fallo.
  ready.catch(() => {})
  finished.catch((error: unknown) => console.error('No se pudo cambiar de pantalla:', error))
}
