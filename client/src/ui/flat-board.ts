import { tr } from './locale.ts'
import type { MoveEvent } from '../../../shared/types.ts'
import type { Board, BoardOptions } from '../board/types.ts'
import { h, sleep } from './dom.ts'
import { figure } from './texts.ts'

/** Tablero plano de reserva: se usa si el equipo no puede abrir la escena 3D. */
export function createFlatBoard({ container }: BoardOptions): Board {
  const squares = new Map<string, HTMLElement>()
  const root = h('div', { class: 'flat-board', role: 'img', 'aria-label': tr('Tablero', 'Board') })
  for (let rank = 8; rank >= 1; rank--) for (const file of 'abcdefgh') {
    const square = h('div', { class: (file.charCodeAt(0) + rank) % 2 ? 'light' : 'dark' })
    squares.set(`${file}${rank}`, square)
    root.append(square)
  }
  container.append(root)

  const setPosition = (fen: string, last?: { from: string; to: string }) => {
    fen.split(' ')[0]!.split('/').forEach((row, i) => {
      let file = 0
      for (const letter of row.replace(/\d/g, (n) => '.'.repeat(Number(n)))) {
        const name = `${'abcdefgh'[file++]}${8 - i}`
        const square = squares.get(name)!
        square.textContent = letter === '.' ? '' : figure(letter, 'b')
        square.dataset.piece = letter === '.' ? '' : letter === letter.toUpperCase() ? 'w' : 'b'
        square.toggleAttribute('data-last', name === last?.from || name === last?.to)
      }
    })
  }
  return {
    setAccents() {},
    setPosition,
    async intro() {},
    async playMove(move: MoveEvent, onLand?: () => void) { setPosition(move.fen, move); onLand?.(); await sleep(350) },
    showQuality() {}, showIllegal() {}, setThinking() {},
    async finish() {},
    setView() {},
    dispose() { root.remove() },
  }
}
