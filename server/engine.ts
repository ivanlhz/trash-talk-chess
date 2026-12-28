// Stockfish en un proceso aparte. Solo alimenta la pantalla y al rival de prácticas.
import { spawn, type ChildProcess } from 'node:child_process'
import { createInterface } from 'node:readline'
import { createRequire } from 'node:module'
import path from 'node:path'
import { Chess, type PieceSymbol, type Square } from 'chess.js'
import type { Quality } from '../shared/types.ts'

const binary = path.join(path.dirname(createRequire(import.meta.url).resolve('stockfish/package.json')), 'bin', 'stockfish-19-lite-single.js')

/** Puntuación desde el punto de vista de las blancas. */
export interface Score { cp: number; mate: number | null; best: string | null }

/** Precisión de una jugada según cuánta probabilidad de ganar conserva (fórmula de Lichess). */
export function moveAccuracy(before: Score, after: Score, color: 'w' | 'b'): number {
  const lost = (winChance(before.cp) - winChance(after.cp)) * (color === 'w' ? 1 : -1)
  return lost <= 0 ? 100 : Math.max(0, Math.min(100, 103.1668100711649 * Math.exp(-0.04354415386753951 * lost) - 3.166924740191411 + 1))
}

export class Engine {
  private proc: ChildProcess | null = null
  private onLine: (line: string) => void = () => {}
  private queue: Promise<unknown> = Promise.resolve()

  private boot(): ChildProcess {
    if (this.proc) return this.proc
    const proc = spawn(process.execPath, [binary], { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true })
    proc.on('exit', () => { if (this.proc === proc) this.proc = null })
    proc.on('error', () => { if (this.proc === proc) this.proc = null })
    proc.stdin!.on('error', () => {})
    createInterface({ input: proc.stdout! }).on('line', (line) => this.onLine(line))
    proc.stdin!.write('uci\nisready\n')
    return (this.proc = proc)
  }

  analyse(fen: string, movetime = 500): Promise<Score> {
    const chess = new Chess(fen)
    const sign = chess.turn() === 'w' ? 1 : -1
    if (chess.isCheckmate()) return Promise.resolve({ cp: -sign * 10_000, mate: 0, best: null })
    if (chess.isDraw() || chess.isStalemate()) return Promise.resolve({ cp: 0, mate: null, best: null })
    const job = this.queue.then(() => new Promise<Score>((resolve, reject) => {
      const proc = this.boot()
      const score: Score = { cp: 0, mate: null, best: null }
      const timer = setTimeout(() => { proc.kill(); reject(new Error('Stockfish no responde')) }, movetime + 15_000)
      this.onLine = (line) => {
        const m = /score (cp|mate) (-?\d+)/.exec(line)
        if (m) {
          const value = Number(m[2]) * sign
          score.mate = m[1] === 'mate' ? value : null
          score.cp = m[1] === 'mate' ? Math.sign(value) * 10_000 : value
        }
        if (line.startsWith('bestmove')) {
          clearTimeout(timer)
          this.onLine = () => {}
          score.best = line.split(' ')[1] ?? null
          resolve(score)
        }
      }
      proc.stdin!.write(`position fen ${fen}\ngo movetime ${movetime}\n`)
    }))
    this.queue = job.catch(() => {})
    return job
  }

  close(): void { this.proc?.kill(); this.proc = null }
}

/** Curva de Lichess: de centipeones a probabilidad de victoria. */
export const winChance = (cp: number): number => 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cp)) - 1)

const VALUE: Record<PieceSymbol, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 }

/** ¿La pieza recién movida se ofrece a cambio de bastante menos? */
export function isSacrifice(fenAfter: string, to: string, piece: string, captured?: string): boolean {
  if (piece === 'p' || piece === 'k') return false
  const chess = new Chess(fenAfter)
  const takers = chess.moves({ verbose: true }).filter((m) => m.to === to)
  if (!takers.length) return false
  const given = VALUE[piece as PieceSymbol] - (captured ? VALUE[captured as PieceSymbol] : 0)
  const owner = chess.turn() === 'w' ? 'b' : 'w'
  const defended = chess.attackers(to as Square, owner).length > 0
  const cheapest = Math.min(...takers.map((m) => (m.piece === 'k' ? 99 : VALUE[m.piece])))
  return given - (defended ? cheapest : 0) >= 2
}

export function classify(before: Score, after: Score, mover: 'w' | 'b', playedBest: boolean, sacrifice: boolean): Quality {
  const mine = (s: Score) => (mover === 'w' ? winChance(s.cp) : 100 - winChance(s.cp))
  const loss = mine(before) - mine(after)
  if (sacrifice && loss < 3 && mine(after) >= 45 && mine(before) < 97) return 'brilliant'
  if (loss >= 30) return 'blunder'
  if (loss >= 18) return 'mistake'
  if (loss >= 9) return 'inaccuracy'
  return playedBest || loss < 1 ? 'best' : 'good'
}
