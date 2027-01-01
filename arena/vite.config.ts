import type { PublicStats } from '../shared/publicStats.ts'
import { defineConfig } from 'vite'
import { copyFileSync, mkdirSync, writeFileSync, existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { pack, unpack } from '../shared/spectator.ts'
import { summarize, type Result } from './results.ts'

export default defineConfig(async () => {
  const root = import.meta.dirname
  const source = join(root, '../resultados')
  const records: Result[] = JSON.parse(readFileSync(join(source, 'index.json'), 'utf8'))
  // Duelo de ejemplo ya publicado en Git, independiente de la clasificación.
  const example = await pack(JSON.parse(readFileSync(join(root, '../.harness/progress/results/F-028/partida-real.json'), 'utf8')))
  const demo = { ...summarize(await unpack(example)), id: 'gemini', replay: true }
  const files: string[] = []
  const games = []
  const seen = new Set<string>()
  for (const record of records.sort((a,b) => b.id.localeCompare(a.id))) {
    const { id, w, b, moves, winner, reason } = record
    if (!/^\d{14}-[a-f0-9]{4}$/.test(id) || seen.has(id)) throw Error('Id no válido ' + id)
    seen.add(id)
    const file = id + '.txt'
    const replay = existsSync(join(source, file))
    let movesOnly = false
    if (replay) {
      const data = readFileSync(join(source, file), 'utf8').trim()
      const game = summarize(await unpack(data))
      if (game.practice || game.w !== w || game.b !== b || game.moves !== moves ||
          game.winner !== winner || game.reason !== reason) throw Error('Repetición incoherente ' + id)
      movesOnly = game.movesOnly
      files.push(file)
    }
    const statsFile = id + '.json'
    const stats: PublicStats | null = existsSync(join(source, statsFile))
      ? JSON.parse(readFileSync(join(source, statsFile), 'utf8')) : null
    if (stats) {
      if (Math.ceil((stats.w.moves + stats.b.moves) / 2) !== moves) throw Error('Estadísticas incoherentes ' + id)
      files.push(statsFile)
    }
    games.push({ id, w, b, moves, winner, reason, replay, movesOnly,
      costs: stats ? [stats.w.usage?.cost ?? null, stats.b.usage?.cost ?? null] : null })

  }
  if (!games.length) throw Error('No hay partidas públicas')
  return {
    base: './',
    define: { PUBLIC_GAMES: JSON.stringify(games), PUBLIC_DEMO: JSON.stringify(demo) },
    plugins: [{
      name: 'copy-spectator',
      writeBundle() {
        copyFileSync(join(root, '../client/dist/watch.html'), join(root, 'dist/watch.html'))
        const output = join(root, 'dist/resultados')
        mkdirSync(output, { recursive: true })
        writeFileSync(join(output, 'gemini.txt'), example)
        for (const file of files) copyFileSync(join(source, file), join(output, file))
      },
    }],
  }
})
