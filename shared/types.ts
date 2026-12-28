// Contrato entre el árbitro (server) y la pantalla (client).
export type Color = 'w' | 'b'

export interface PlayerConfig {
  provider: string
  model: string
  modelLabel: string
  effort: string
  persona: string
}

/** Cómo se paga: solo con 'api' el coste se cobra de verdad. */
export type Billing = 'subscription' | 'api' | 'local' | 'unknown'

export interface PlayerInfo extends PlayerConfig {
  company: string
  accent: string
  billing: Billing
}

export interface Usage {
  /** Entrada nueva, sin contar la que sale de la caché. */
  input: number
  cacheRead: number
  cacheWrite: number
  /** Incluye el razonamiento. */
  output: number
  reasoning: number
  /** Dólares a precio de API; null si no se conoce. */
  cost: number | null
}

export interface MatchConfig {
  white: PlayerConfig
  black: PlayerConfig
  language: 'es' | 'en'
  /** Segundos por jugada; 0 = sin límite. */
  moveSeconds: number
  /** Jugadas completas antes de la decisión de los jueces; 0 = sin límite. */
  maxMoves: number
  /** Partidas seguidas entre los dos, alternando colores. */
  games: number
}

/** Marcador de la serie antes de la partida en curso, con los colores de esa partida. */
export interface SeriesInfo {
  total: number
  game: number
  score: Record<Color, number> & { draws: number }
  /** Al acabar esta partida empieza otra sola. */
  next: boolean
}

export type Quality = 'brilliant' | 'best' | 'good' | 'inaccuracy' | 'mistake' | 'blunder'

export interface MoveEvent {
  type: 'move'
  color: Color
  ply: number
  san: string
  from: string
  to: string
  piece: string
  captured?: string
  /** Casilla de la pieza capturada; difiere de `to` al capturar al paso. */
  capturedSquare?: string
  promotion?: string
  castle?: 'k' | 'q'
  fen: string
  check: boolean
  mate: boolean
  thought: string
  say: string
  ms: number
}

export interface EvalEvent {
  type: 'eval'
  ply: number
  /** Centipeones desde el punto de vista de las blancas. */
  cp: number
  /** Mate en N; positivo si lo dan las blancas. */
  mate: number | null
  /** Probabilidad de victoria de las blancas, 0-100. */
  win: number
  quality: Quality | null
  best: string | null
  /** Precisión de la jugada, 0-100, con la fórmula de Lichess. */
  accuracy: number | null
}

export type EndReason =
  | 'checkmate' | 'stalemate' | 'repetition' | 'fifty' | 'material'
  | 'resign' | 'time' | 'illegal' | 'silence' | 'judges' | 'stopped'

export type GameEvent =
  | { type: 'start'; id: string; white: PlayerInfo; black: PlayerInfo; config: MatchConfig; fen: string }
  | { type: 'waiting'; color: Color; connected: boolean }
  | { type: 'turn'; color: Color; ply: number }
  | { type: 'think'; color: Color; text: string }
  | MoveEvent
  | EvalEvent
  | { type: 'chat'; color: Color; text: string }
  | { type: 'illegal'; color: Color; attempt: string; count: number; max: number }
  | { type: 'paused'; color: Color; message: string }
  | { type: 'resumed' }
  /** Consumo acumulado del jugador en la partida. */
  | { type: 'usage'; color: Color; usage: Usage }
  | { type: 'end'; winner: Color | null; reason: EndReason; lastWords?: string }

export type LoggedEvent = GameEvent & { t: number }

export interface ProviderInfo {
  id: string
  label: string
  company: string
  accent: string
  status: 'ready' | 'needs' | 'external'
  hint: string
  models: { id: string; label: string; efforts?: string[] }[]
  /** Permite escribir a mano el nombre del modelo. */
  freeModel?: boolean
}
