import { spawnSync, execFile } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import type { Billing, PlayerConfig, PlayerInfo, ProviderInfo } from '../shared/types.ts'
import { acpAgent, agyBinary, opencodeBinary } from './agents/acp.ts'
import { claudeAgent } from './agents/claude.ts'
import { codexAgent, codexHome } from './agents/codex.ts'
import { openaiAgent } from './agents/openai.ts'
import { sparringAgent } from './agents/sparring.ts'
import type { Agent, AgentContext } from './agents/types.ts'

const env = (name: string) => process.env[name]?.trim() || undefined
const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max']
const API_EFFORTS = ['low', 'medium', 'high']

const CLAUDE_MODELS = [
  { id: 'claude-opus-5-6', label: 'Opus 5.6', efforts: EFFORTS },
  { id: 'claude-fable-5-2', label: 'Fable 5.2', efforts: EFFORTS },
  { id: 'claude-sonnet-5-6', label: 'Sonnet 5.6', efforts: EFFORTS },
  { id: 'claude-haiku-5-5', label: 'Haiku 5.5', efforts: EFFORTS },
]

// Se abre sin shell: en Windows tiene que ser el ejecutable, no un .cmd.
const CLAUDE_BINARY = process.platform === 'win32' ? 'claude.exe' : 'claude'

interface Provider {
  id: string; label: string; company: string; accent: string; billing: Billing; freeModel?: boolean
  probe(): Promise<Pick<ProviderInfo, 'status' | 'hint' | 'models'>>
  create(ctx: AgentContext): Agent
}

const installed = new Map<string, boolean>()
function has(command: string): boolean {
  if (!installed.has(command)) installed.set(command, spawnSync(process.platform === 'win32' ? 'where' : 'which', [command], { windowsHide: true }).status === 0)
  return installed.get(command)!
}

function codexModels(): ProviderInfo['models'] {
  try {
    const cache = JSON.parse(readFileSync(path.join(codexHome, 'models_cache.json'), 'utf8')) as { models: any[] }
    return cache.models.filter((m) => m.visibility === 'list').map((m) => ({
      id: m.slug as string,
      label: String(m.display_name ?? m.slug),
      efforts: (m.supported_reasoning_levels as { effort: string }[]).map((r) => r.effort).filter((e) => EFFORTS.includes(e)),
    }))
  } catch { return [] }
}

let opencodeModels: Promise<string[]> | null = null
function listOpencode(): Promise<string[]> {
  return (opencodeModels ??= new Promise((resolve) => {
    execFile(opencodeBinary(), ['models'], { timeout: 45_000, windowsHide: true, maxBuffer: 4e6 }, (error, stdout) => {
      if (error) opencodeModels = null
      resolve(error ? [] : stdout.split(/\r?\n/).filter((l) => /^[\w@.-]+\/\S+$/.test(l)))
    })
  }))
}
/** «gemini-helium-high» es el modelo gemini-helium con esfuerzo alto: se juntan en uno. */
export function agyModels(list: string): ProviderInfo['models'] {
  const models = new Map<string, { id: string; label: string; efforts: string[] }>()
  for (const [, id, effort, label] of list.matchAll(/^(gemini-\S+?)(?:-(low|medium|high|xhigh|max))?\t+(.+?)(?: \([^)]*\))?\s*$/gm)) {
    const model = models.get(id!) ?? { id: id!, label: label!, efforts: [] }
    if (effort) model.efforts = EFFORTS.filter((e) => e === effort || model.efforts.includes(e))
    models.set(id!, model)
  }
  return [...models.values()]
}

let agyList: Promise<ProviderInfo['models']> | null = null
function listAgy(): Promise<ProviderInfo['models']> {
  return (agyList ??= new Promise((resolve) => {
    execFile(agyBinary(), ['models'], { timeout: 20_000, windowsHide: true }, (error, stdout) => {
      const models = error ? [] : agyModels(stdout)
      if (!models.length) agyList = null
      resolve(models)
    }).stdin?.end()
  }))
}
const pretty = (id: string) => id.split('/').pop()!.replace(/-free$/, ' (gratis)')

async function listOpenai(baseUrl: string, key?: string): Promise<string[]> {
  const response = await fetch(`${baseUrl}/models`, { headers: key ? { authorization: `Bearer ${key}` } : {}, signal: AbortSignal.timeout(2500) })
  if (!response.ok) throw new Error(String(response.status))
  return ((await response.json()) as { data: { id: string }[] }).data.map((m) => m.id)
}

function api(id: string, label: string, company: string, accent: string, url: string, keyName: string, filter: RegExp): Provider {
  return {
    id, label, company, accent, billing: 'api', freeModel: true,
    async probe() {
      const key = env(keyName)
      if (!key) return { status: 'needs', hint: `Añade ${keyName} al archivo .env y reinicia.`, models: [] }
      const ids = await listOpenai(url, key).catch(() => null)
      if (!ids) return { status: 'needs', hint: `${company} no acepta la clave de ${keyName} o no hay conexión.`, models: [] }
      return { status: 'ready', hint: 'Consumo por API.', models: ids.map((m) => m.replace(/^models\//, '')).filter((m) => filter.test(m)).map((m) => ({ id: m, label: m, efforts: API_EFFORTS })) }
    },
    create: (ctx) => openaiAgent(ctx, url, env(keyName)),
  }
}

function local(id: string, label: string, company: string, accent: string, url: () => string, help: string, key?: () => string | undefined, efforts?: string[], billing: Billing = 'local'): Provider {
  return {
    id, label, company, accent, billing, freeModel: true,
    async probe() {
      const ids = url() ? await listOpenai(url(), key?.()).catch(() => null) : null
      if (!ids?.length) return { status: 'needs', hint: help, models: [] }
      return { status: 'ready', hint: 'Corre en tu equipo.', models: ids.map((m) => ({ id: m, label: m, efforts })) }
    },
    create: (ctx) => openaiAgent(ctx, url(), key?.()),
  }
}

const ollamaUrl = () => `${(env('OLLAMA_URL') ?? 'http://127.0.0.1:11434').replace(/\/$/, '')}/v1`

const PROVIDERS: Provider[] = [
  {
    id: 'claude', label: 'Claude · suscripción', company: 'Anthropic', accent: '#e07a52', billing: 'subscription',
    async probe() {
      return has(CLAUDE_BINARY)
        ? { status: 'ready', hint: 'Usa tu sesión de Claude Code.', models: CLAUDE_MODELS }
        : { status: 'needs', hint: 'Instala Claude Code e inicia sesión con «claude».', models: [] }
    },
    create: (ctx) => claudeAgent(ctx),
  },
  {
    id: 'codex', label: 'ChatGPT · suscripción', company: 'OpenAI', accent: '#2fc39a', billing: 'subscription',
    async probe() {
      if (!has('codex')) return { status: 'needs', hint: 'Instala Codex CLI.', models: [] }
      if (!existsSync(path.join(codexHome, 'auth.json'))) return { status: 'needs', hint: 'Inicia sesión con «codex login».', models: [] }
      return { status: 'ready', hint: 'Usa tu sesión de ChatGPT en Codex.', models: codexModels() }
    },
    create: codexAgent,
  },
  {
    id: 'antigravity', label: 'Gemini · Antigravity', company: 'Google', accent: '#5b93ff', billing: 'subscription',
    async probe() {
      if (agyBinary() === 'agy' && !has('agy')) return { status: 'needs', hint: 'Instala Antigravity CLI desde antigravity.google.', models: [] }
      const models = await listAgy()
      return models.length
        ? { status: 'ready', hint: 'Usa tu cuenta de Google en Antigravity.', models }
        : { status: 'needs', hint: 'Antigravity no responde: abre «agy» en una terminal y comprueba la sesión y la conexión.', models: [] }
    },
    create: (ctx) => acpAgent(ctx, 'antigravity'),
  },
  {
    id: 'gemini', label: 'Gemini · CLI', company: 'Google', accent: '#5b93ff', billing: 'subscription', freeModel: true,
    async probe() {
      if (!has('gemini')) return { status: 'needs', hint: 'Instala Gemini CLI.', models: [] }
      if (!env('GOOGLE_CLOUD_PROJECT') && !env('GEMINI_API_KEY')) {
        return { status: 'needs', hint: 'Google ya no admite cuentas personales aquí: usa Gemini · Antigravity. Con cuenta de empresa, añade GOOGLE_CLOUD_PROJECT a .env.', models: [] }
      }
      return { status: 'ready', hint: 'Usa tu sesión de Gemini CLI.', models: ['gemini-2.5-pro', 'gemini-2.5-flash'].map((id) => ({ id, label: id })) }
    },
    create: (ctx) => acpAgent(ctx, 'gemini'),
  },
  {
    id: 'opencode-google', label: 'Gemini · por OpenCode', company: 'Google', accent: '#5b93ff', billing: 'api',
    async probe() {
      const skip = /image|tts|live|audio|computer-use|deep-research|embedding|robotics/
      const models = (await listOpencode()).filter((m) => m.startsWith('google/gemini') && !skip.test(m)).reverse()
      return models.length
        ? { status: 'ready', hint: 'Usa la clave de Google guardada en OpenCode.', models: models.map((id) => ({ id, label: pretty(id), efforts: API_EFFORTS })) }
        : { status: 'needs', hint: 'Añade Google con «bunx opencode auth login».', models: [] }
    },
    create: (ctx) => acpAgent(ctx, 'opencode'),
  },
  {
    id: 'opencode', label: 'OpenCode', company: 'OpenCode', accent: '#f2c14b', billing: 'api',
    async probe() {
      const rank = (m: string) => (m.startsWith('opencode/') ? 0 : 1)
      const models = (await listOpencode()).filter((m) => !m.startsWith('google/')).sort((a, b) => rank(a) - rank(b))
      return models.length
        ? { status: 'ready', hint: 'Modelos de tu OpenCode; los marcados como gratis no piden clave.', models: models.map((id) => ({ id, label: rank(id) ? id : pretty(id) })) }
        : { status: 'needs', hint: 'OpenCode no responde. Ejecuta «bun install» en el proyecto.', models: [] }
    },
    create: (ctx) => acpAgent(ctx, 'opencode'),
  },
  {
    id: 'claude-api', label: 'Claude · API', company: 'Anthropic', accent: '#e07a52', billing: 'api',
    async probe() {
      if (!env('ANTHROPIC_API_KEY')) return { status: 'needs', hint: 'Añade ANTHROPIC_API_KEY al archivo .env y reinicia.', models: [] }
      return has(CLAUDE_BINARY) ? { status: 'ready', hint: 'Consumo por API.', models: CLAUDE_MODELS } : { status: 'needs', hint: 'Instala Claude Code.', models: [] }
    },
    create: (ctx) => claudeAgent(ctx, env('ANTHROPIC_API_KEY')),
  },
  api('openai-api', 'ChatGPT · API', 'OpenAI', '#2fc39a', 'https://api.openai.com/v1', 'OPENAI_API_KEY', /^(gpt-[5-9]|o\d)(?!.*(audio|realtime|image|transcribe|tts|search|codex))/),
  api('gemini-api', 'Gemini · API', 'Google', '#5b93ff', 'https://generativelanguage.googleapis.com/v1beta/openai', 'GEMINI_API_KEY', /^gemini(?!.*(image|tts|live|audio|embedding|computer))/),
  api('openrouter', 'OpenRouter', 'OpenRouter', '#b58cff', 'https://openrouter.ai/api/v1', 'OPENROUTER_API_KEY', /./),
  local('strata', 'Strata · local', 'Local', '#d9dde3', () => env('STRATA_URL') ?? 'http://127.0.0.1:8080/v1', 'Arranca un modelo con «strata launch».', undefined, API_EFFORTS),
  local('ollama', 'Ollama · local', 'Local', '#d9dde3', ollamaUrl, 'Ollama está sin modelos o cerrado. Descarga uno, por ejemplo «ollama pull qwen3:8b».'),
  local('lmstudio', 'LM Studio · local', 'Local', '#d9dde3', () => env('LMSTUDIO_URL') ?? 'http://127.0.0.1:1234/v1', 'Abre LM Studio y arranca su servidor local.'),
  local('custom', 'Otra API compatible', 'Propio', '#ff7fa8', () => env('CUSTOM_BASE_URL') ?? '', 'Define CUSTOM_BASE_URL (y CUSTOM_API_KEY si hace falta) en .env.', () => env('CUSTOM_API_KEY'), undefined, 'api'),
  {
    id: 'external', label: 'Agente externo · MCP', company: 'Agente externo', accent: '#ff7fa8', billing: 'unknown', freeModel: true,
    async probe() { return { status: 'external', hint: 'Te damos una dirección MCP para pegar en cualquier agente.', models: [{ id: 'agente', label: 'Mi agente' }] } },
    create() { throw new Error('Un agente externo se conecta solo') },
  },
  {
    id: 'sparring', label: 'Stockfish · prácticas', company: 'Stockfish', accent: '#9fb3c8', billing: 'local',
    async probe() {
      return { status: 'ready', hint: 'No es un LLM. Sirve para probar sin gastar tokens.', models: [{ id: 'facil', label: 'Despistado' }, { id: 'medio', label: 'Decente' }, { id: 'dificil', label: 'Implacable' }] }
    },
    create: sparringAgent,
  },
]

export async function listProviders(): Promise<ProviderInfo[]> {
  return Promise.all(PROVIDERS.map(async ({ id, label, company, accent, freeModel, probe }) => ({ id, label, company, accent, freeModel, ...(await probe()) })))
}

const find = (id: string): Provider => {
  const provider = PROVIDERS.find((p) => p.id === id)
  if (!provider) throw new Error(`Proveedor desconocido: ${id}`)
  return provider
}

export function describePlayer(config: PlayerConfig): PlayerInfo {
  const { company, accent, billing } = find(config.provider)
  return { ...config, company, accent, billing }
}

export const createAgent = (ctx: AgentContext): Agent => find(ctx.config.provider).create(ctx)
