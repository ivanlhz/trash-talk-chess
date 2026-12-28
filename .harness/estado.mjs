// Cambia el estado de una tarea: node .harness/estado.mjs F-002 In-Progress ["nota"]
import { readFileSync, writeFileSync } from 'node:fs'
const [, , id, state, note] = process.argv
const file = new URL('./features.json', import.meta.url)
const board = JSON.parse(readFileSync(file, 'utf8'))
const task = board.features.find((f) => f.id === id)
if (!task || !board.states.includes(state)) throw new Error(`Tarea o estado desconocido: ${id} ${state}`)
const open = board.features.filter((f) => f.state === 'In-Progress' && f.id !== id)
if (state === 'In-Progress' && open.length >= board.policy.in_progress_limit) throw new Error(`Límite alcanzado: ${open.map((f) => f.id)}`)
task.state = state
if (note) task.notes = note
writeFileSync(file, JSON.stringify(board, null, 2) + '\n')
console.log(`${id} → ${state}`)
