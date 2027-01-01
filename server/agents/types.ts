import type { PlayerConfig, Usage } from '../../shared/types.ts'

export interface ToolResult { text: string; isError?: boolean }

export interface AgentContext {
  config: PlayerConfig
  language?: 'es' | 'en'
  /** Carpeta vacía propia: el jugador no arranca dentro del proyecto. */
  cwd: string
  mcpUrl: string
  systemPrompt: string
  onThink(text: string): void
  /** Consumo nuevo desde el último aviso. Sin `cost`, el árbitro lo calcula con la tarifa pública. */
  onUsage(usage: Omit<Usage, 'cost'> & { cost?: number }): void
  /** Vía directa a las herramientas para los adaptadores que no hablan MCP. */
  callTool(name: string, args: Record<string, unknown>): Promise<ToolResult>
}

export interface Agent {
  start(): Promise<void>
  /** Se resuelve cuando el modelo termina de responder; rechaza si hay un fallo técnico. */
  turn(prompt: string): Promise<void>
  /** Corta la respuesta en curso sin cerrar la sesión: hay modelos que siguen llamando a herramientas después de mover. */
  interrupt?(): void
  close(): void
}
