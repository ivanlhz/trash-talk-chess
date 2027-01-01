import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { readLog } from '../server/history.ts'
import { pack, unpack } from '../shared/spectator.ts'
import { summarize } from './results.ts'

// Selección explícita de una sola partida. No publica ni recorre el historial.
const id = process.argv[2] ?? ''
const raw = readLog(id)
if (!raw) throw Error('Indica el identificador de una partida guardada en data/partidas, sin .json')
const data = await pack(JSON.parse(raw))
const events = await unpack(data)
console.log(summarize(events))
for (const event of events) {
  if (event.type === 'move') console.log(event.color, event.san, event.say)
  if (event.type === 'chat') console.log(event.color, event.text)
  if (event.type === 'end' && event.lastWords) console.log(event.lastWords)
}
writeFileSync(join(import.meta.dirname, 'games', id + '.txt'), data + '\n', { flag: 'wx' })
console.log('Revisa los nombres y el chat antes de subir la partida. El archivo sigue en tu equipo.')
