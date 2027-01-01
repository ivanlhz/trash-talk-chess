import type { SetupData } from './choice.ts'
import { english } from './locale.ts'

const labels = new Map(Object.entries({
  'Bocazas': 'Trash talker', 'Gran maestro altivo': 'Arrogant grandmaster', 'Poeta trágico': 'Tragic poet',
  'Villano de película': 'Movie villain', 'Colega nervioso': 'Nervous friend', 'Profesional': 'Professional',
  'Stockfish · prácticas': 'Stockfish · practice', 'Mi agente': 'My agent', 'Agente externo · MCP': 'External agent · MCP',
  'Otra API compatible': 'Compatible API', 'Gemini · por OpenCode': 'Gemini · via OpenCode',
  'Claude · suscripción': 'Claude · subscription', 'ChatGPT · suscripción': 'ChatGPT · subscription',
  'Despistado': 'Distracted', 'Decente': 'Decent', 'Implacable': 'Relentless',
  'Agente externo': 'External agent', 'Propio': 'Custom',
}))

const hints: Record<string, [string, string]> = {
  claude: ['Uses your Claude Code session.', 'Install Claude Code and sign in with “claude”.'],
  codex: ['Uses your ChatGPT session in Codex.', 'Install Codex CLI and run “codex login”.'],
  antigravity: ['Uses your Google account in Antigravity.', 'Install Antigravity CLI and check your session with “agy”.'],
  gemini: ['Uses your Gemini CLI session.', 'Install Gemini CLI and set GOOGLE_CLOUD_PROJECT for work accounts. Use Antigravity for personal accounts.'],
  'opencode-google': ['Uses the Google key saved in OpenCode.', 'Add Google with “bunx opencode auth login”.'],
  opencode: ['Free models do not require a key.', 'OpenCode unavailable. Run “bun install” in the project.'],
  external: ['Paste the MCP address into your agent.', ''],
  sparring: ['Practice without tokens against a chess engine.', ''],
  strata: ['Runs locally.', 'Start a model with “strata launch”.'],
  ollama: ['Runs locally.', 'Start Ollama and download a model with “ollama pull qwen3:8b”.'],
  lmstudio: ['Runs locally.', 'Start the local server in LM Studio.'],
  custom: ['Uses your configured API.', 'Set CUSTOM_BASE_URL and optionally CUSTOM_API_KEY in .env.'],
}

export function localizeSetup(data: SetupData): SetupData {
  if (!english) return data
  const label = (s: string) => labels.get(s) ?? s
  for (const p of data.providers) {
    p.label = label(p.label)
    p.company = label(p.company)
    if (p.id === 'sparring' || p.id === 'external') for (const m of p.models) m.label = label(m.label)
    const key = p.hint.match(/[A-Z_]+_KEY/)?.[0]
    p.hint = hints[p.id]?.[p.status === 'needs' ? 1 : 0] ??
      (p.status !== 'needs' ? 'Billed via API.' : key ? `Check ${key} in .env and your connection, then restart.` : 'Install Claude Code.')
  }
  for (const persona of data.personas) persona.label = label(persona.label)
  return data
}
