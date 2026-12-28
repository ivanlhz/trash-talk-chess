import { writeFileSync } from 'node:fs'
import path from 'node:path'
import type { Agent, AgentContext } from './types.ts'
import { deferred, LineProcess, type Deferred, type Json } from './process.ts'

/** Claude Code en una sola sesión abierta. Sin clave usa la suscripción; con clave, la API. */
export function claudeAgent(ctx: AgentContext, apiKey?: string): Agent {
  let line: LineProcess | null = null
  let current: Deferred | null = null
  let dead: Error | null = null
  const settle = (error?: Error) => { const c = current; current = null; if (error) c?.reject(error); else c?.resolve() }

  const onMessage = (m: Json) => {
    if (m.type === 'stream_event') {
      const delta = m.event?.delta
      if (delta?.type === 'thinking_delta') ctx.onThink(delta.thinking ?? '')
    } else if (m.type === 'result') {
      // `usage` y `total_cost_usd` cambian de alcance según la versión; esto es siempre lo gastado desde el resultado anterior.
      for (const u of Object.values((m.model_usage_since_last_result ?? {}) as Record<string, Json>)) {
        ctx.onUsage({ input: u.inputTokens ?? 0, cacheRead: u.cacheReadInputTokens ?? 0, cacheWrite: u.cacheCreationInputTokens ?? 0, output: u.outputTokens ?? 0, reasoning: u.thinkingTokens ?? 0, cost: u.costUSD })
      }
      settle(m.is_error ? new Error(String(m.result ?? m.errors?.join(' ') ?? m.subtype)) : undefined)
    }
  }

  return {
    async start() {
      const mcp = path.join(ctx.cwd, 'mcp.json')
      const system = path.join(ctx.cwd, 'system.txt')
      writeFileSync(mcp, JSON.stringify({ mcpServers: { chess_table: { type: 'http', url: ctx.mcpUrl } } }))
      writeFileSync(system, ctx.systemPrompt)
      const env: NodeJS.ProcessEnv = {}
      for (const [key, value] of Object.entries(process.env)) {
        if (!/^(CLAUDECODE|CLAUDE_CODE_|CLAUDE_EFFORT|ANTHROPIC_)/i.test(key)) env[key] = value
      }
      if (apiKey) env.ANTHROPIC_API_KEY = apiKey
      const args = ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--include-partial-messages', '--verbose',
        '--model', ctx.config.model, '--system-prompt-file', system, '--mcp-config', mcp, '--strict-mcp-config',
        '--setting-sources', '', '--settings', '{"showThinkingSummaries":true}', '--tools', '',
        '--allowedTools', 'mcp__chess_table', '--no-session-persistence']
      if (ctx.config.effort) args.push('--effort', ctx.config.effort)
      line = new LineProcess('claude', args, { cwd: ctx.cwd, env }, onMessage, (error) => { dead = error; settle(error) })
    },
    turn(prompt) {
      if (dead) return Promise.reject(dead)
      current = deferred()
      line!.send({ type: 'user', message: { role: 'user', content: prompt } })
      return current.promise
    },
    close() { line?.close() },
  }
}
