import { tr } from './locale.ts'
// Qué rival queda elegido a partir de uno guardado o de una partida anterior.
import type { PlayerConfig, ProviderInfo } from '../../../shared/types.ts'
import { effortLabel } from './labels.ts'

export interface SetupData { providers: ProviderInfo[]; personas: { id: string; label: string }[] }

export const usable = (data: SetupData, id?: string): ProviderInfo | undefined => data.providers.find((p) => p.id === id && p.status !== 'needs')

/** Conserva el esfuerzo si el modelo nuevo también lo admite. */
export function withModel(player: PlayerConfig, model?: { id: string; label: string; efforts?: string[] }): PlayerConfig {
  const efforts = model?.efforts ?? []
  const effort = efforts.includes(player.effort) ? player.effort : efforts.includes('medium') ? 'medium' : efforts[0] ?? ''
  return { ...player, model: model?.id ?? '', modelLabel: model?.label ?? '', effort }
}

/** El mismo jugador si todavía se puede usar; null si su conexión o su modelo ya no están. */
export function restore(data: SetupData, player: PlayerConfig | undefined): PlayerConfig | null {
  const provider = usable(data, player?.provider)
  if (!provider || !player?.model) return null
  const known = provider.models.find((m) => m.id === player.model)
  if (!known && !provider.freeModel) return null
  const persona = data.personas.some((p) => p.id === player.persona) ? player.persona : data.personas[0]!.id
  const { provider: id, model, modelLabel, effort } = player
  return withModel({ provider: id, model, modelLabel, effort, persona }, known ?? { id: model, label: modelLabel || model })
}

/**
 * Rival para una revancha. Nunca se cambia por otro sin decirlo: si no está disponible, la esquina
 * queda sin modelo y el duelo no puede empezar hasta que se elija uno.
 */
export function rematchPlayer(data: SetupData, wanted: PlayerConfig, fallback: PlayerConfig): { player: PlayerConfig; problem: string | null } {
  const name = wanted.modelLabel || wanted.model
  const player = restore(data, wanted)
  if (!player) return { player: { ...fallback, model: '', modelLabel: '', effort: '' }, problem: tr(`${name} ya no está disponible: elige otro modelo.`, `${name} is unavailable. Choose another model.`) }
  if (player.effort === wanted.effort) return { player, problem: null }
  return { player, problem: `${name}${tr(' ya no ofrece el esfuerzo de aquella partida: jugará ', ' no longer offers the previous effort and will play ')}${player.effort ? tr(`con esfuerzo ${effortLabel(player.effort).toLowerCase()}`, `with ${effortLabel(player.effort).toLowerCase()} effort`) : tr('sin elegir esfuerzo', 'with default effort')}.` }
}
