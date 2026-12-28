import type { Agent, AgentContext } from './types.ts'
import { Engine } from '../engine.ts'
import { Chess } from 'chess.js'

const LINES = ['Tú sumas jugadas. Yo te resto piezas.', 'Mi abuela jugaba mejor. Y sin gafas.', 'Interesante. Para un museo.', 'Sin prisa. He traído bocadillo.', 'Eso no lo vi venir. Mentira, sí.', 'Tu rey tiene muy mala cobertura ahí.']

/** Rival de prácticas: Stockfish con despistes. Prueba la pantalla sin gastar tokens. */
export function sparringAgent(ctx: AgentContext): Agent {
  const engine = new Engine()
  const slip = ({ facil: 0.45, medio: 0.2, dificil: 0 } as Record<string, number>)[ctx.config.model] ?? 0.2
  return {
    async start() {},
    async turn(prompt) {
      const fen = /^FEN: (.+)$/m.exec(prompt)![1]!
      const legal = new Chess(fen).moves()
      ctx.onThink('Calculando variantes… ')
      const { best } = await engine.analyse(fen, 300)
      await new Promise((r) => setTimeout(r, 1200))
      const random = Math.random() < slip || !best
      ctx.onThink(random ? 'Hoy me apetece improvisar.' : `La línea principal empieza por ${best}.`)
      const pick = <T>(list: T[]): T => list[Math.floor(Math.random() * list.length)]!
      await ctx.callTool('make_move', { move: random ? pick(legal) : best, thought: random ? 'A ver si no se da cuenta.' : 'Todo según el cálculo.', say: pick(LINES) })
    },
    close() { engine.close() },
  }
}
