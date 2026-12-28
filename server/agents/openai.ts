import type { Agent, AgentContext } from './types.ts'
import type { Json } from './process.ts'
import { TOOLS } from '../tools.ts'

const tools = TOOLS.map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.inputSchema } }))
const MAX_STEPS = 8

/** Cualquier API compatible con OpenAI: OpenAI, Gemini, OpenRouter, Ollama, LM Studio… */
export function openaiAgent(ctx: AgentContext, baseUrl: string, apiKey?: string): Agent {
  let controller: AbortController | null = null

  async function complete(messages: Json[]): Promise<Json> {
    const response = await fetch(`${baseUrl.replace(/\/$/, '')}/chat/completions`, {
      method: 'POST',
      signal: controller!.signal,
      headers: { 'content-type': 'application/json', ...(apiKey ? { authorization: `Bearer ${apiKey}` } : {}) },
      body: JSON.stringify({ model: ctx.config.model, messages, tools, stream: true, stream_options: { include_usage: true }, ...(ctx.config.effort ? { reasoning_effort: ctx.config.effort } : {}) }),
    })
    if (!response.ok) throw new Error(`${response.status} del proveedor: ${(await response.text()).slice(0, 300)}`)
    const message: Json = { role: 'assistant', content: '', tool_calls: [] }
    let buffer = ''
    let usage: Json | null = null
    for await (const chunk of response.body!.pipeThrough(new TextDecoderStream())) {
      buffer += chunk
      const lines = buffer.split('\n')
      buffer = lines.pop()!
      for (const line of lines) {
        if (!line.startsWith('data:') || line.includes('[DONE]')) continue
        const data = JSON.parse(line.slice(5)) as Json
        if (data.error) throw new Error(String(data.error.message ?? data.error))
        // Algunos lo repiten acumulado en cada trozo: vale el último.
        if (data.usage) usage = data.usage
        const delta = data.choices?.[0]?.delta
        if (!delta) continue
        const thought = delta.reasoning_content ?? delta.reasoning
        if (typeof thought === 'string') ctx.onThink(thought)
        if (delta.content) message.content += delta.content
        for (const part of delta.tool_calls ?? []) {
          const { index = message.tool_calls.length, function: fn, ...rest } = part
          const call = (message.tool_calls[index] ??= { type: 'function', function: { name: '', arguments: '' } })
          // `rest` conserva extras como la firma de pensamiento que Gemini exige devolver.
          for (const [key, value] of Object.entries(rest)) if (value) call[key] = value
          if (fn?.name) call.function.name = fn.name
          if (fn?.arguments) call.function.arguments += fn.arguments
        }
      }
    }
    if (usage) {
      const { prompt_tokens: prompt = 0, completion_tokens: completion = 0, total_tokens: total = 0 } = usage
      const cacheRead = usage.prompt_tokens_details?.cached_tokens ?? 0
      // Gemini deja el razonamiento fuera de completion_tokens, pero no del total.
      const output = Math.max(completion, total - prompt)
      ctx.onUsage({ input: Math.max(0, prompt - cacheRead), cacheRead, cacheWrite: 0, output, reasoning: usage.completion_tokens_details?.reasoning_tokens ?? output - completion, ...(typeof usage.cost === 'number' ? { cost: usage.cost } : {}) })
    }
    message.tool_calls = message.tool_calls.filter(Boolean)
    if (!message.tool_calls.length) delete message.tool_calls
    return message
  }

  return {
    async start() {},
    async turn(prompt) {
      controller = new AbortController()
      // Cada aviso lleva la posición completa: no hace falta arrastrar los turnos anteriores.
      const messages: Json[] = [{ role: 'system', content: ctx.systemPrompt }, { role: 'user', content: prompt }]
      for (let step = 0; step < MAX_STEPS; step++) {
        const message = await complete(messages)
        if (!message.tool_calls) return
        messages.push(message)
        let moved = false
        for (const call of message.tool_calls) {
          let args: Record<string, unknown> | null = null
          try { args = JSON.parse(call.function.arguments || '{}') } catch { /* se devuelve al modelo como error */ }
          const result = args ? await ctx.callTool(call.function.name, args) : { text: 'Invalid JSON arguments.', isError: true }
          moved ||= call.function.name === 'make_move' && !result.isError
          messages.push({ role: 'tool', tool_call_id: call.id, content: result.text })
        }
        if (moved) return
      }
    },
    close() { controller?.abort() },
  }
}
