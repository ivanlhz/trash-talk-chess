import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import { homedir } from 'node:os'
import { createRequire } from 'node:module'
import { createServer, type AddressInfo } from 'node:net'
import path from 'node:path'
import type { Agent, AgentContext } from './types.ts'
import { Rpc, type Json } from './process.ts'

const freePort = () => new Promise<number>((resolve, reject) => {
  const probe = createServer().once('error', reject)
  probe.listen(0, '127.0.0.1', () => { const { port } = probe.address() as AddressInfo; probe.close(() => resolve(port)) })
})

interface AcpLaunch { command: string; args: string[]; env: NodeJS.ProcessEnv; shell: boolean; systemInPrompt: boolean }

export function opencodeBinary(): string {
  if (process.env.OPENCODE_BIN) return process.env.OPENCODE_BIN
  const root = path.dirname(createRequire(import.meta.url).resolve('opencode-ai/package.json'))
  return path.join(root, 'bin', 'opencode.exe')
}

/** Los MCP personales del usuario se apagan solo en esta sesión. */
function userServers(): Json {
  for (const name of ['opencode.json', 'opencode.jsonc']) {
    try {
      const { mcp = {} } = JSON.parse(readFileSync(path.join(homedir(), '.config', 'opencode', name), 'utf8'))
      return Object.fromEntries(Object.entries(mcp as Json).map(([id, server]) => [id, { ...server, enabled: false }]))
    } catch { /* no existe o lleva comentarios */ }
  }
  return {}
}

// Varios OpenCode arrancando a la vez comparten base de datos y alguno se queda colgado: van de uno en uno.
let opencodeQueue: Promise<unknown> = Promise.resolve()

function opencode(ctx: AgentContext): AcpLaunch {
  const config = {
    default_agent: 'chess_player',
    model: ctx.config.model,
    mcp: userServers(),
    agent: { title: { disable: true }, chess_player: { mode: 'primary', prompt: ctx.systemPrompt, permission: { '*': 'deny', 'chess_table_*': 'allow' } } },
  }
  return { command: opencodeBinary(), args: ['acp', '--print-logs', '--log-level', 'ERROR'], env: { ...process.env, OPENCODE_CONFIG_CONTENT: JSON.stringify(config) }, shell: false, systemInPrompt: false }
}

/** Cualquier nombre que no empiece por «mcp_» ni «call_mcp_». Sin negaciones: agy usa expresiones de Go, que no las tienen. */
const NOT_MCP = ((): string => {
  const others = (prefixes: string[]): string => {
    const heads = [...new Set(prefixes.map((p) => p[0]!))]
    const next = heads.map((head) => {
      const tails = prefixes.filter((p) => p[0] === head).map((p) => p.slice(1))
      return tails.includes('') ? null : `${head}(${others(tails)})?`
    })
    return [`[^${heads.join('')}].*`, ...next.filter((n) => n !== null)].join('|')
  }
  return others(['mcp_', 'call_mcp_'])
})()

/** Herramienta terminada que no era del tablero: ni archivos, ni terminal, ni internet. */
export const cheating = (update: Json): boolean => update.status === 'completed' && Boolean(update.name) && !/^(mcp_chess_table_|call_mcp_)/.test(update.name)

/** El instalador de Antigravity lo deja siempre aquí en Windows, aunque el PATH aún no lo sepa. */
export function agyBinary(): string {
  if (process.env.AGY_BIN) return process.env.AGY_BIN
  const installed = path.join(process.env.LOCALAPPDATA ?? '', 'agy', 'bin', 'agy.exe')
  return process.platform === 'win32' && existsSync(installed) ? installed : 'agy'
}

/**
 * Antigravity es un agente de programación: lee archivos y busca en internet sin preguntar, así que podría hacer trampas.
 * Los permisos no cubren la búsqueda web: un hook deniega toda herramienta que no sea del tablero. Si el hook falla, agy la deja pasar, y entonces `cheating` cierra la sesión.
 * Con carpeta de datos propia no toca los ajustes ni las conversaciones del usuario. La sesión de Google la guarda el sistema.
 */
function antigravity(ctx: AgentContext): AcpLaunch {
  const home = path.join(ctx.cwd, '.agy')
  mkdirSync(path.join(home, 'antigravity-cli'), { recursive: true })
  mkdirSync(path.join(home, 'config'), { recursive: true })
  const answer = JSON.stringify({ decision: 'deny', reason: 'Only the chess_table tools are available.' })
  writeFileSync(path.join(home, 'config', 'hooks.json'), JSON.stringify({
    only_the_board: { PreToolUse: [{ matcher: NOT_MCP, hooks: [{ type: 'command', command: process.platform === 'win32' ? `echo ${answer}` : `echo '${answer}'`, timeout: 10 }] }] },
  }))
  writeFileSync(path.join(home, 'antigravity-cli', 'settings.json'), JSON.stringify({
    permissions: { allow: ['mcp(chess_table/*)'], deny: ['read_file', 'write_file', 'command', 'read_url', 'execute_url', 'download_url'].map((action) => `${action}(*)`) },
  }))
  return { command: agyBinary(), args: ['acp', '--gemini-dir', home], env: process.env, shell: false, systemInPrompt: true }
}

function gemini(ctx: AgentContext): AcpLaunch {
  mkdirSync(path.join(ctx.cwd, '.gemini'), { recursive: true })
  writeFileSync(path.join(ctx.cwd, '.gemini', 'settings.json'), JSON.stringify({ tools: { core: [] } }))
  if (!/^[\w.-]+$/.test(ctx.config.model)) throw new Error('Nombre de modelo no válido')
  return {
    command: 'gemini', args: ['--experimental-acp', '--model', ctx.config.model, '--allowed-mcp-server-names', 'chess_table', '--extensions', 'none'],
    env: process.env, shell: process.platform === 'win32', systemInPrompt: true,
  }
}

/** Clases de herramienta que nunca son del tablero. */
const BUILT_IN = new Set(['read', 'edit', 'delete', 'move', 'search', 'execute', 'fetch'])

const LAUNCH = { opencode, antigravity, gemini }

/** Agent Client Protocol: el mismo adaptador para OpenCode, Antigravity y Gemini CLI. */
export function acpAgent(ctx: AgentContext, kind: keyof typeof LAUNCH): Agent {
  let rpc: Rpc | null = null
  let session = ''
  let first = true
  let dead: Error | null = null
  // Por ACP, OpenCode solo cuenta el último paso de cada turno: el total se lee de su API local.
  const password = randomBytes(18).toString('base64url')
  let port = 0
  const counted = new Set<string>()
  let failTurn: ((error: Error) => void) | null = null
  const launch = LAUNCH[kind](ctx)

  // OpenCode reintenta sin avisar cuando se agota la cuota: el motivo solo aparece en su registro.
  function onLog(text: string): void {
    const reason = /error\.error="([^"]*(?:limit|quota|unauthori[sz]ed|api key|credit|billing|not found)[^"]*)/i.exec(text)?.[1]
    if (/free usage limit/i.test(reason ?? '')) failTurn?.(new Error('Se ha agotado la cuota gratuita de OpenCode. Espera a que se renueve o elige otro modelo.'))
    else if (reason) failTurn?.(new Error(reason.replace(/^AI_\w+: /, '').slice(0, 200)))
  }

  async function countOpencode(): Promise<void> {
    const response = await fetch(`http://127.0.0.1:${port}/session/${session}/message?directory=${encodeURIComponent(ctx.cwd)}`, {
      headers: { authorization: `Basic ${btoa(`opencode:${password}`)}` }, signal: AbortSignal.timeout(5000),
    })
    if (!response.ok) throw new Error(String(response.status))
    for (const { info } of await response.json() as { info: Json }[]) {
      if (info.role !== 'assistant' || !info.time?.completed || counted.has(info.id)) continue
      counted.add(info.id)
      const { input = 0, output = 0, reasoning = 0, cache } = info.tokens ?? {}
      ctx.onUsage({ input, cacheRead: cache?.read ?? 0, cacheWrite: cache?.write ?? 0, output: output + reasoning, reasoning, cost: info.cost ?? 0 })
    }
  }

  async function open(): Promise<void> {
    dead = null
    const [args, env] = [[...launch.args], { ...launch.env }]
    if (kind === 'opencode') {
      port = await freePort()
      args.push('--port', String(port), '--hostname', '127.0.0.1')
      env.OPENCODE_SERVER_PASSWORD = password
      delete env.OPENCODE_SERVER_USERNAME
    }
    rpc = new Rpc(launch.command, args, { cwd: ctx.cwd, env, shell: launch.shell, onLog }, {
      notify(method, params) {
        const update = params.update
        if (method === 'session/update' && update?.sessionUpdate === 'agent_thought_chunk') ctx.onThink(update.content?.text ?? '')
        if (kind !== 'antigravity' || method !== 'session/update') return
        if (cheating(update)) {
          // Se cierra la sesión entera: lo que ha averiguado no puede servirle ni en esta jugada ni en las siguientes.
          dead = new Error(`Antigravity ha usado una herramienta que no es del tablero (${update.name}).`)
          failTurn?.(dead)
          rpc?.close()
          return
        }
        // Sus fallos, como quedarse sin cuota, llegan como si los dijera el modelo.
        const said = update?.sessionUpdate === 'agent_message_chunk' ? String(update.content?.text ?? '').trim() : ''
        if (said.startsWith('⚠')) failTurn?.(new Error(said.replace(/^⚠\uFE0F?\s*/, '').slice(0, 200)))
      },
      request(method, params) {
        if (method !== 'session/request_permission') return undefined
        // Los argumentos los escribe el modelo: que nombren el tablero no significa nada.
        const { rawInput, args, content, ...call } = (params.toolCall ?? {}) as Json
        const ours = !BUILT_IN.has(call.kind) && JSON.stringify(call).includes('chess_table')
        const option = (params.options as Json[]).find((o) => o.kind === (ours ? 'allow_always' : 'reject_once'))
          ?? (params.options as Json[]).find((o) => o.kind === (ours ? 'allow_once' : 'reject_always'))
        return { outcome: option ? { outcome: 'selected', optionId: option.optionId } : { outcome: 'cancelled' } }
      },
      exit(error) { dead = error },
    })
    await rpc.call('initialize', { protocolVersion: 1, clientCapabilities: {}, clientInfo: { name: 'trash-talk-chess', version: '1.0.0' } }, 45_000)
    const created = await rpc.call('session/new', { cwd: ctx.cwd, mcpServers: [{ type: 'http', name: 'chess_table', url: ctx.mcpUrl, headers: [] }] }, kind === 'opencode' ? 20_000 : 60_000)
    session = created.sessionId
    if (kind !== 'gemini') {
      const options = (await rpc.call('session/set_config_option', { sessionId: session, configId: 'model', value: ctx.config.model }, 30_000)).configOptions as Json[]
      const effort = options?.find((o) => o.category === 'thought_level' || o.id === 'effort')
      if (ctx.config.effort && effort?.options?.some((o: Json) => o.value === ctx.config.effort)) {
        await rpc.call('session/set_config_option', { sessionId: session, configId: effort.id, value: ctx.config.effort }, 30_000)
      }
    }
  }

  let closed = false
  return {
    start() {
      if (kind !== 'opencode') return open()
      const job = opencodeQueue.then(async () => {
        if (closed) return
        try { await open() } catch (error) {
          rpc?.close()
          if (closed) return
          console.warn('OpenCode no arrancó, segundo intento:', error instanceof Error ? error.message : error)
          await open()
        }
      })
      opencodeQueue = job.catch(() => {})
      return job
    },
    async turn(prompt) {
      if (dead) throw dead
      const text = first && launch.systemInPrompt ? `${ctx.systemPrompt}\n\n${prompt}` : prompt
      first = false
      const failed = new Promise<never>((_, reject) => { failTurn = reject })
      try {
        const reply = await Promise.race([rpc!.call('session/prompt', { sessionId: session, prompt: [{ type: 'text', text }] }), failed])
        const u = reply?.usage as Json | undefined
        if (kind === 'opencode') await countOpencode().catch((error) => console.warn('OpenCode no dice su consumo:', error instanceof Error ? error.message : error))
        else if (u) {
          // Antigravity ya incluye el razonamiento en la salida.
          const reasoning = u.thoughtTokens ?? 0
          ctx.onUsage({ input: u.inputTokens ?? 0, cacheRead: u.cachedReadTokens ?? 0, cacheWrite: u.cachedWriteTokens ?? 0, output: (u.outputTokens ?? 0) + (kind === 'antigravity' ? 0 : reasoning), reasoning })
        }
      }
      finally { failTurn = null }
    },
    interrupt() { rpc?.notify('session/cancel', { sessionId: session }) },
    close() { closed = true; rpc?.close() },
  }
}
