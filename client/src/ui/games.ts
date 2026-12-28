import type { PlayedGame } from '../../../shared/history.ts'
import { pgnGame, pgnName, toPgn, type PgnGame } from '../../../shared/pgn.ts'
import type { LoggedEvent } from '../../../shared/types.ts'
import { h } from './dom.ts'

async function fetchLog(id: string): Promise<LoggedEvent[]> {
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

/** Abre la repetición y cierra los paneles que hubiera encima. */
export function watch(events: LoggedEvent[]): void {
  document.querySelectorAll('dialog').forEach((dialog) => dialog.close())
  watcher(events)
}
export const watchGame = async (id: string): Promise<void> => watch(await fetchLog(id))
