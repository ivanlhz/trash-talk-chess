import { publicStats } from '../shared/publicStats.ts'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { readAll, readLog } from '../server/history.ts'
import { pack, packMoves, unpack } from '../shared/spectator.ts'
import { summarize, resultOf, type Result } from './results.ts'

const target = join(import.meta.dirname, '../resultados')
const selector = process.argv[2]
const records = readAll().filter(r => selector === '--all' || r.id === selector)
if (!records.length) throw Error('Indica un id o --all y comprueba DATA_DIR/partidas.jsonl')
mkdirSync(target, { recursive: true })
const index = join(target, 'index.json')
const results: Result[] = existsSync(index) ? JSON.parse(readFileSync(index, 'utf8')) : []
const ids = new Set(results.map(r => r.id))
let added = 0
for (const record of records) {
  if (!/^\d{14}-[a-f0-9]{4}$/.test(record.id)) throw Error('Identificador no válido')
  const file = join(target, record.id + '.txt')
  if (record.reason === 'stopped') continue
  if ([record.white, record.black].some(p => p.provider === 'sparring' || p.company === 'Stockfish')) continue
  if (!ids.has(record.id)) {
    results.push(resultOf(record))
    ids.add(record.id)
  }
  if (process.argv.includes('--stats')) {
    writeFileSync(join(target, record.id + '.json'), JSON.stringify(publicStats(record)) + '\n')
  }
  if (existsSync(file) || !process.argv.includes('--replay')) continue
  const raw = readLog(record.id)
  const data = raw ? await pack(JSON.parse(raw), process.argv.includes('--chat')) : await packMoves(record)
  const events = await unpack(data)
  const game = summarize(events)
  const san = events.flatMap(e => e.type === 'move' ? [e.san] : [])
  if (game.practice || game.winner !== record.winner || game.reason !== record.reason ||
    JSON.stringify(san) !== JSON.stringify(record.san)) throw Error('Resultado incoherente en ' + record.id)
  if (selector !== '--all') {
    console.log(game)
    for (const e of events) {
      if (e.type === 'move') console.log(e.color, e.san, e.say)
      if (e.type === 'chat') console.log(e.color, e.text)
      if (e.type === 'end' && e.lastWords) console.log(e.lastWords)
    }
  }
  writeFileSync(file, data + '\n', { flag: 'wx' })
  added++
}
writeFileSync(index, JSON.stringify(results, null, 2) + '\n')
console.log(results.length, 'resultados y', added, 'repeticiones nuevas. Revisa los datos antes de publicar.')
