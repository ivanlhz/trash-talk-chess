// Una línea de JSON por partida acabada: añadir nunca pone en riesgo lo anterior.
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import type { GameRecord } from '../shared/history.ts'
import { count, newTally, playerStats } from '../shared/stats.ts'
import type { LoggedEvent } from '../shared/types.ts'
import { DATA } from './data.ts'

const FILE = path.join(DATA, 'partidas.jsonl')
/** Registro completo de cada partida, para volver a verla. */
const LOGS = path.join(DATA, 'partidas')
const logFile = (id: string) => path.join(LOGS, `${id}.json`)

/** null si la partida no llegó a un resultado. */
export function toRecord(events: LoggedEvent[]): GameRecord | null {
  const start = events.find((e) => e.type === 'start')
  const end = events.find((e) => e.type === 'end')
  if (!start || !end || end.reason === 'stopped') return null
  const tally = newTally()
  for (const event of events) count(tally, event)
  return {
    id: start.id, date: new Date().toISOString(),
    white: { ...start.white, stats: playerStats(tally.w) }, black: { ...start.black, stats: playerStats(tally.b) },
    winner: end.winner, reason: end.reason, san: events.flatMap((e) => (e.type === 'move' ? [e.san] : [])),
  }
}

export function save(record: GameRecord, events: LoggedEvent[]): void {
  mkdirSync(LOGS, { recursive: true })
  writeFileSync(logFile(record.id), JSON.stringify(events))
  appendFileSync(FILE, JSON.stringify(record) + '\n')
}

export const hasLog = (id: string): boolean => existsSync(logFile(id))

/** null si no existe; el identificador viene de la red y no puede salirse de la carpeta. */
export function readLog(id: string): string | null {
  if (!/^\d{14}-[0-9a-f]{4}$/.test(id) || !hasLog(id)) return null
  return readFileSync(logFile(id), 'utf8')
}

export function readAll(): GameRecord[] {
  let text: string
  try { text = readFileSync(FILE, 'utf8') } catch { return [] }
  return text.split('\n').flatMap((line) => {
    if (!line.trim()) return []
    // Un apagón puede dejar la última línea a medias.
    try { return [JSON.parse(line) as GameRecord] } catch { console.warn('Partida ilegible en el historial, se omite.'); return [] }
  })
}
