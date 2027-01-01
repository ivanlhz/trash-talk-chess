import type { Agent, AgentContext } from './types.ts'
import { Engine } from '../engine.ts'
import { Chess } from 'chess.js'

export function practiceLine(prompt: string, en: boolean): string {
  const move = /^Your opponent just played (\S+)\.$/m.exec(prompt)?.[1]
  if (!move) return en ? 'Ready for a lesson?' : '¿Listo para una clase?'
  if (move.endsWith('+')) return en ? 'A check? You have my attention.' : '¿Un jaque? Ya tienes mi atención.'
  if (move.includes('x')) return en ? 'Enjoy that souvenir from ' + move + '.' : 'Disfruta del recuerdo de ' + move + '.'
  if (move.startsWith('O-O')) return en ? 'Nice castle. Where is the moat?' : 'Bonito castillo. ¿Y el foso?'
  if (/^Chat cue.*: ANSWER/m.test(prompt)) return en ? 'After ' + move + '? Ask me again tomorrow.' : '¿Después de ' + move + '? Pregúntame mañana.'
  return en ? 'Was ' + move + ' the warm-up?' : '¿' + move + ' era el calentamiento?'
}

/** Rival de prácticas: Stockfish con despistes. Prueba la pantalla sin gastar tokens. */
export function sparringAgent(ctx: AgentContext): Agent {
  const en = ctx.language === 'en'
  const engine = new Engine()
  const slip = ({ facil: 0.45, medio: 0.2, dificil: 0 } as Record<string, number>)[ctx.config.model] ?? 0.2
  return {
    async start() {},
    async turn(prompt) {
      const fen = /^FEN: (.+)$/m.exec(prompt)![1]!
      const legal = new Chess(fen).moves()
      ctx.onThink(en ? 'Calculating lines… ' : 'Calculando variantes… ')
      const { best } = await engine.analyse(fen, 300)
      await new Promise((r) => setTimeout(r, 1200))
      const random = Math.random() < slip || !best
      ctx.onThink(en ? (random ? 'Time to improvise.' : 'The main line starts with ' + best + '.') : random ? 'Hoy me apetece improvisar.' : `La línea principal empieza por ${best}.`)
      const pick = <T>(list: T[]): T => list[Math.floor(Math.random() * list.length)]!
      await ctx.callTool('make_move', { move: random ? pick(legal) : best, thought: en ? (random ? 'Maybe that went unnoticed.' : 'Just as calculated.') : random ? 'A ver si no se da cuenta.' : 'Todo según el cálculo.', say: practiceLine(prompt, en) })
    },
    close() { engine.close() },
  }
}
