// Procesos hijos que hablan JSON por líneas.
import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { createInterface } from 'node:readline'

export type Json = Record<string, any>

export class LineProcess {
  readonly proc: ChildProcess
  private stderr = ''
  private closed = false
  private readonly shell: boolean

  constructor(command: string, args: string[], options: { cwd: string; env?: NodeJS.ProcessEnv; shell?: boolean; onLog?(text: string): void },
    onMessage: (message: Json) => void, onExit: (error: Error) => void) {
    this.shell = options.shell ?? false
    this.proc = spawn(command, args, { cwd: options.cwd, env: options.env ?? process.env, shell: this.shell, windowsHide: true, stdio: 'pipe' })
    this.proc.stderr!.on('data', (d) => { this.stderr = (this.stderr + d).slice(-1500); options.onLog?.(String(d)) })
    this.proc.stdin!.on('error', () => {})
    createInterface({ input: this.proc.stdout! }).on('line', (line) => {
      let message: Json
      try { message = JSON.parse(line) } catch { return }
      onMessage(message)
    })
    this.proc.on('error', (error) => { if (!this.closed) onExit(new Error(`No se pudo abrir ${command}: ${error.message}`)) })
    this.proc.on('exit', (code) => {
      if (!this.closed) onExit(new Error(`${command.split(/[\\/ ]/).pop()} se cerró (código ${code}). ${this.stderr.trim().slice(-300)}`.trim()))
    })
  }

  send(message: Json): void { this.proc.stdin!.write(JSON.stringify(message) + '\n') }

  close(): void {
    if (this.closed) return
    this.closed = true
    // Con shell, matar al padre dejaría vivo el CLI de verdad.
    if (this.shell && process.platform === 'win32' && this.proc.pid) spawnSync('taskkill', ['/pid', String(this.proc.pid), '/T', '/F'], { windowsHide: true })
    else this.proc.kill()
  }
}

export interface Deferred { promise: Promise<void>; resolve(): void; reject(error: unknown): void }
export function deferred(): Deferred {
  let resolve!: () => void
  let reject!: (error: unknown) => void
  const promise = new Promise<void>((a, b) => { resolve = a; reject = b })
  promise.catch(() => {})
  return { promise, resolve, reject }
}

/** Cliente JSON-RPC sobre un LineProcess (Codex app-server y ACP). */
export class Rpc {
  private readonly line: LineProcess
  private id = 0
  private readonly pending = new Map<number, { resolve(v: any): void; reject(e: Error): void }>()

  constructor(command: string, args: string[], options: ConstructorParameters<typeof LineProcess>[2], handlers: {
    notify(method: string, params: Json): void
    request(method: string, params: Json): unknown
    exit(error: Error): void
  }) {
    this.line = new LineProcess(command, args, options, (m) => {
      if (m.method && m.id !== undefined) {
        const result = handlers.request(m.method, m.params ?? {})
        this.line.send(result === undefined
          ? { jsonrpc: '2.0', id: m.id, error: { code: -32601, message: 'No disponible' } }
          : { jsonrpc: '2.0', id: m.id, result })
      } else if (m.method) handlers.notify(m.method, m.params ?? {})
      else {
        const waiting = this.pending.get(m.id)
        this.pending.delete(m.id)
        if (m.error) waiting?.reject(new Error([m.error.message, m.error.data?.message ?? m.error.data?.details].filter(Boolean).join(': ')))
        else waiting?.resolve(m.result)
      }
    }, (error) => {
      for (const p of this.pending.values()) p.reject(error)
      this.pending.clear()
      handlers.exit(error)
    })
  }

  call(method: string, params: Json, timeout = 0): Promise<any> {
    const id = ++this.id
    return new Promise((resolve, reject) => {
      const timer = timeout ? setTimeout(() => { this.pending.delete(id); reject(new Error(`${method} no responde`)) }, timeout) : undefined
      this.pending.set(id, {
        resolve: (v) => { clearTimeout(timer); resolve(v) },
        reject: (e) => { clearTimeout(timer); reject(e) },
      })
      this.line.send({ jsonrpc: '2.0', id, method, params })
    })
  }

  notify(method: string, params: Json = {}): void { this.line.send({ jsonrpc: '2.0', method, params }) }
  close(): void {
    this.line.close()
    for (const p of this.pending.values()) p.reject(new Error('Sesión cerrada'))
    this.pending.clear()
  }
}
