import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'
import type { Agent, AgentContext } from './types.ts'
import { deferred, Rpc, type Deferred, type Json } from './process.ts'

export const codexHome = process.env.CODEX_HOME ?? path.join(homedir(), '.codex')

// Un ajedrecista no necesita terminal, navegador, subagentes ni objetivos propios.
// code_mode_host se queda: es la vía por la que Codex llama a las herramientas MCP.
const OFF = ['shell_tool', 'unified_exec', 'plugins', 'apps', 'multi_agent', 'multi_agent_v2', 'browser_use', 'computer_use', 'in_app_browser',
  'image_generation', 'view_image', 'goals', 'sleep_tool', 'tool_suggest', 'skill_mcp_dependency_install']

/** Los MCP personales del usuario se apagan solo en esta sesión. */
function userServers(): Json {
  try {
    const names = readFileSync(path.join(codexHome, 'config.toml'), 'utf8').matchAll(/^\[mcp_servers\.([A-Za-z0-9_-]+)\]/gm)
    return Object.fromEntries([...names].map((m) => [`mcp_servers.${m[1]}.enabled`, false]))
  } catch { return {} }
}

/** Codex con la sesión de ChatGPT, por su servidor persistente. */
export function codexAgent(ctx: AgentContext): Agent {
  let rpc: Rpc | null = null
  let thread = ''
  let current: Deferred | null = null
  let dead: Error | null = null
  const settle = (error?: Error) => { const c = current; current = null; if (error) c?.reject(error); else c?.resolve() }

  return {
    async start() {
      rpc = new Rpc('codex', ['app-server', ...OFF.flatMap((f) => ['--disable', f])], { cwd: ctx.cwd, shell: process.platform === 'win32' }, {
        notify(method, params) {
          if (method === 'item/reasoning/summaryTextDelta' || method === 'item/reasoning/textDelta') ctx.onThink(params.delta ?? '')
          else if (method === 'item/reasoning/summaryPartAdded') ctx.onThink('\n')
          else if (method === 'thread/tokenUsage/updated' && params.threadId === thread) {
            const u = params.tokenUsage.last as Json
            const [cacheRead, cacheWrite] = [u.cachedInputTokens ?? 0, u.cacheWriteInputTokens ?? 0]
            ctx.onUsage({ input: Math.max(0, u.inputTokens - cacheRead - cacheWrite), cacheRead, cacheWrite, output: u.outputTokens, reasoning: u.reasoningOutputTokens ?? 0 })
          } else if (method === 'turn/completed' && params.threadId === thread) {
            const { status, error } = params.turn
            settle(status === 'failed' ? new Error(error?.message ?? 'Codex no pudo responder') : undefined)
          }
        },
        request(method, params) {
          if (method === 'mcpServer/elicitation/request') {
            return { action: params.serverName === 'chess_table' ? 'accept' : 'decline', content: params.serverName === 'chess_table' ? {} : null, _meta: null }
          }
          return undefined
        },
        exit(error) { dead = error; settle(error) },
      })
      await rpc.call('initialize', { clientInfo: { name: 'trash-talk-chess', title: 'Trash Talk Chess', version: '1.0.0' }, capabilities: null }, 30_000)
      rpc.notify('initialized')
      const started = await rpc.call('thread/start', {
        model: ctx.config.model, cwd: ctx.cwd, approvalPolicy: 'never', sandbox: 'read-only', ephemeral: true, baseInstructions: ctx.systemPrompt,
        config: {
          ...userServers(),
          web_search: 'disabled',
          'agents.enabled': false,
          'skills.include_instructions': false,
          'mcp_servers.chess_table.url': ctx.mcpUrl,
          'mcp_servers.chess_table.required': true,
          'mcp_servers.chess_table.default_tools_approval_mode': 'approve',
        },
      }, 60_000)
      thread = started.thread.id
    },
    turn(prompt) {
      if (dead) return Promise.reject(dead)
      const mine = (current = deferred())
      rpc!.call('turn/start', {
        threadId: thread, effort: ctx.config.effort || null, summary: 'detailed', input: [{ type: 'text', text: prompt, text_elements: [] }],
      }).catch((error) => { if (current === mine) settle(error) })
      return mine.promise
    },
    close() { rpc?.close() },
  }
}
