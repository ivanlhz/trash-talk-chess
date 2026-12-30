import type { Agent, AgentContext } from './types.ts'
import { Engine } from '../engine.ts'
import { Chess } from 'chess.js'

/** Pregunta, respuesta y reacción. */
const TALK = [
  ['¿Playa o montaña?', 'Montaña. La arena no se va nunca.', 'Respuesta de quien no sabe nadar.'],
  ['¿Tortilla con cebolla o sin ella?', 'Con cebolla. Y no hay debate.', 'Por fin algo en lo que coincidimos.'],
  ['¿Qué animal sería un jefe terrible?', 'La gaviota: grita, roba y se va.', 'Vale, esa me la apunto.'],
  ['¿Cuál es la verdura más sospechosa?', 'El pepino. Algo esconde.', 'Lo sabía. Nadie es tan fresco.'],
  ['¿Madrugar o trasnochar?', 'Trasnochar. El alba está sobrevalorada.', 'Se te nota en la cara.'],
  ['¿Qué superpoder inútil elegirías?', 'Adivinar la hora, pero con retraso.', 'Llegas tarde hasta para eso.'],
]
const SMALL_TALK = 'Déjame pensarlo... no, sin más.'

function chatLine(prompt: string): string {
  const last = (who: string): string => { const line = [...prompt.matchAll(new RegExp(`^${who}: (".*")$`, 'gm'))].at(-1); return line ? JSON.parse(line[1]!) as string : '' }
  if (/^Chat cue.*: ANSWER/m.test(prompt)) return TALK.find(([question]) => question === last('Opponent'))?.[1] ?? SMALL_TALK
  if (/^Chat cue.*: REACT/m.test(prompt)) return TALK.find(([question]) => question === last('You'))?.[2] ?? 'Me sirve.'
  const fresh = TALK.filter(([question]) => !prompt.includes(question!))
  return fresh[Math.floor(Math.random() * fresh.length)]![0]!
}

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
      await ctx.callTool('make_move', { move: random ? pick(legal) : best, thought: random ? 'A ver si no se da cuenta.' : 'Todo según el cálculo.', say: chatLine(prompt) })
    },
    close() { engine.close() },
  }
}
