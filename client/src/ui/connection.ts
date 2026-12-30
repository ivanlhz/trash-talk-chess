import type { LoggedEvent, SeriesInfo } from '../../../shared/types.ts'
import type { Invite } from './match.ts'

export type Message = { kind: 'snapshot'; events: LoggedEvent[]; invites: Invite[]; now: number; series: SeriesInfo } | { kind: 'reset'; invites: Invite[]; series: SeriesInfo } | { kind: 'series'; series: SeriesInfo } | { kind: 'event'; event: LoggedEvent }

/** Mantiene abierto el canal con el árbitro. Al volver, el registro completo llega solo. */
export class Connection {
  private failures = 0
  private socket: WebSocket | null = null
  private readonly onMessage: (message: Message) => void
  private readonly onStatus: (online: boolean) => void

  constructor(onMessage: (message: Message) => void, onStatus: (online: boolean) => void) {
    this.onMessage = onMessage
    this.onStatus = onStatus
    this.open()
  }

  /** Vuelve a pedir el estado del directo. */
  refresh(): void { this.socket?.close() }

  private open(): void {
    const socket = this.socket = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`)
    socket.addEventListener('open', () => { this.failures = 0; this.onStatus(true) })
    socket.addEventListener('message', ({ data }) => this.onMessage(JSON.parse(data as string) as Message))
    socket.addEventListener('close', () => {
      this.onStatus(false)
      setTimeout(() => this.open(), Math.min(5000, 400 * 2 ** this.failures++))
    })
  }
}
