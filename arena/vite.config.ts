import { defineConfig } from 'vite'
import { copyFileSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { unpack } from '../shared/spectator.ts'
import { summarize } from './results.ts'

export default defineConfig(async () => {
  const root = import.meta.dirname
  const files = readdirSync(join(root, 'games')).filter(f => f.endsWith('.txt')).sort((a, b) => Number(a.startsWith('practice-')) - Number(b.startsWith('practice-')) || b.localeCompare(a))
  const games = await Promise.all(files.map(async file => {
    const data = readFileSync(join(root, 'games', file), 'utf8').trim()
    return { id: file.slice(0, -4), data, ...summarize(await unpack(data)) }
  }))
  if (!games.length) throw Error('No hay partidas públicas')
  return {
    base: './',
    define: { PUBLIC_GAMES: JSON.stringify(games) },
    plugins: [{
      name: 'copy-spectator',
      writeBundle() { copyFileSync(join(root, '../client/dist/watch.html'), join(root, 'dist/watch.html')) },
    }],
  }
})
