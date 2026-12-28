import type { Color, LoggedEvent, MatchConfig, PlayerConfig, PlayerInfo } from '../shared/types.ts'
import type { Agent, AgentContext } from '../server/agents/types.ts'
import { Match } from '../server/match.ts'

const player = (provider: string): PlayerConfig => ({ provider, model: 'm', modelLabel: provider, effort: '', persona: 'serio' })
export type Script = (ctx: AgentContext, prompt: string) => Promise<void>

export function setup(scripts: Partial<Record<Color, Script>>, config: Partial<MatchConfig> = {}, cp = 0, startDelay = () => 0) {
  const full: MatchConfig = { white: player('blancas'), black: player('negras'), language: 'es', moveSeconds: 0, maxMoves: 0, games: 1, ...config }
  const info = (c: PlayerConfig): PlayerInfo => ({ ...c, company: c.provider, accent: '#fff', billing: 'api' })
  const events: LoggedEvent[] = []
  const match: Match = new Match(full, { w: info(full.white), b: info(full.black) }, {
    isExternal: (c) => !scripts[c],
    createAgent: (color, ctx, cut = () => {}): Agent => ({ start: () => new Promise((r) => setTimeout(r, startDelay())), turn: (p) => Promise.race([scripts[color]!(ctx, p), new Promise<void>((r) => { cut = r })]), interrupt: () => cut(), close() {} }),
    analyse: async () => ({ cp, mate: null, best: null }),
    price: () => null, mcpUrl: (t) => t, makeCwd: () => '.', onEvent: (e) => events.push(e),
  })
  const of = <T extends LoggedEvent['type']>(type: T) => events.filter((e): e is Extract<LoggedEvent, { type: T }> => e.type === type)
  return { match, events, of }
}

export const play = (...moves: string[]): Script => async (ctx) => {
  await ctx.callTool('make_move', { move: moves.shift(), thought: 'plan secreto', say: 'hola' })
}
