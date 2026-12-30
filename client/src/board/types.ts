import type { Color, EndReason, MoveEvent, Quality } from '../../../shared/types.ts'

export interface BoardOptions { container: HTMLElement; accents: Record<Color, string>; reducedMotion: boolean }

/** Contrato entre la pantalla y la escena 3D. Las promesas se resuelven al acabar la animación. */
export interface Board {
  setAccents(accents: Record<Color, string>): void
  /** Coloca la posición al instante, sin animar (carga y reconexión). */
  setPosition(fen: string, lastMove?: { from: string; to: string }): void
  intro(): Promise<void>
  /** Mueve, captura, enroca o corona, y marca jaque o mate según el suceso. `onLand` avisa cuando la pieza cae en su casilla. */
  playMove(move: MoveEvent, onLand?: () => void): Promise<void>
  showQuality(quality: Quality, square: string): void
  showIllegal(color: Color): void
  /** A quién le toca pensar; null si a nadie. */
  setThinking(color: Color | null): void
  finish(winner: Color | null, reason: EndReason): Promise<void>
  setView(view: 'cinema' | 'top'): void
  dispose(): void
}

export type CreateBoard = (options: BoardOptions) => Board
