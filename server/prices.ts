// Tarifas públicas de models.dev, para los proveedores que cuentan tokens pero no dicen el coste.
import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import type { PlayerInfo, Usage } from '../shared/types.ts'
import { DATA } from './data.ts'

interface Rate { input: number; output: number; cache_read?: number; cache_write?: number }
export type Rates = Record<string, Record<string, Rate>>

const FILE = path.join(DATA, 'precios.json')
const DAY = 86_400_000
/** Sección del catálogo que corresponde a cada conexión. */
const SECTION: Record<string, string> = { codex: 'openai', 'openai-api': 'openai', antigravity: 'google', gemini: 'google', 'gemini-api': 'google' }

let rates: Rates = {}

/** Usa la copia del día; si no hay red, la última que se guardó. */
export async function loadRates(players: PlayerInfo[]): Promise<void> {
  if (!players.some((p) => SECTION[p.provider])) return
  let age = Infinity
  try { rates = JSON.parse(readFileSync(FILE, 'utf8')) as Rates; age = Date.now() - statSync(FILE).mtimeMs } catch { /* aún no hay copia */ }
  if (age < DAY) return
  try {
    const response = await fetch('https://models.dev/api.json', { signal: AbortSignal.timeout(6000) })
    if (!response.ok) throw new Error(String(response.status))
    const catalog = await response.json() as Record<string, { models: Record<string, { cost?: Rate }> }>
    rates = Object.fromEntries([...new Set(Object.values(SECTION))].map((id) => [id, Object.fromEntries(
      Object.entries(catalog[id]?.models ?? {}).flatMap(([model, { cost }]) => (cost ? [[model, cost]] : [])))]))
    mkdirSync(DATA, { recursive: true })
    writeFileSync(FILE, JSON.stringify(rates))
  } catch (error) { console.warn('Sin tarifas nuevas de models.dev:', error instanceof Error ? error.message : error) }
}

export function price(player: PlayerInfo, usage: Omit<Usage, 'cost'>, table: Rates = rates): number | null {
  if (player.billing === 'local') return 0
  const rate = table[SECTION[player.provider] ?? '']?.[player.model]
  if (!rate) return null
  return (usage.input * rate.input + usage.cacheRead * (rate.cache_read ?? rate.input) + usage.cacheWrite * (rate.cache_write ?? rate.input) + usage.output * rate.output) / 1e6
}
