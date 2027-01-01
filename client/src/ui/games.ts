import type { PlayedGame } from '../../../shared/history.ts'
import { pgnGame, pgnName, toPgn, type PgnGame } from '../../../shared/pgn.ts'
import type { LoggedEvent, PlayerConfig } from '../../../shared/types.ts'
import { h } from './dom.ts'

export async function fetchLog(id: string): Promise<LoggedEvent[]> {
  const response = await fetch(`/api/games/${id}`)
  if (!response.ok) throw new Error(String(response.status))
  return await response.json() as LoggedEvent[]
}

function download(game: PgnGame): void {
  const url = URL.createObjectURL(new Blob([toPgn(game)], { type: 'application/x-chess-pgn' }))
  const link = h('a', { href: url, download: pgnName(game) })
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function downloadLog(events: LoggedEvent[]): void {
  const game = pgnGame(events)
  if (game) download(game)
}

/** Las partidas antiguas no guardaron el registro: su PGN lleva solo las jugadas. */
export async function downloadGame(played: PlayedGame): Promise<void> {
  if (played.replay) downloadLog(await fetchLog(played.id))
  else download({ ...played, moves: played.san.map((san) => ({ san })) })
}

type Watcher = (events: LoggedEvent[]) => void
let watcher: Watcher = () => {}
export const onWatch = (next: Watcher): void => { watcher = next }

export const closePanels = (): void => { for (const dialog of document.querySelectorAll('dialog')) dialog.close() }

/** Abre la repetición; quien la pinta cierra antes los paneles que hubiera encima. */
export const watch = (events: LoggedEvent[]): void => watcher(events)
/** Volver a enfrentar a dos rivales. `ready` es falso mientras hay una partida en marcha: empezar otra la cortaría. */
export interface Rematch { ready(): boolean; go(white: PlayerConfig, black: PlayerConfig): void }
let rematch: Rematch = { ready: () => false, go: () => {} }
export const onRematch = (next: Rematch): void => { rematch = next }
export const canRematch = (): boolean => rematch.ready()
export const rematchGame = ({ white, black }: PlayedGame): void => rematch.go(white, black)
export const watchGame = async (id: string): Promise<void> => watch(await fetchLog(id))
