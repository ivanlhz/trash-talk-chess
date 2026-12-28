import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { openaiAgent } from '../server/agents/openai.ts'
import type { AgentContext } from '../server/agents/types.ts'

test('API compatible: streaming troceado, pensamiento, error de herramienta y reintento', async () => {
  const requests: any[] = []
  const server = createServer(async (req, res) => {
    let body = ''
    for await (const c of req) body += c
    requests.push({ ...JSON.parse(body), auth: req.headers.authorization })
    const move = requests.length === 1 ? 'e5' : 'e4'
    const chunks = [
      { reasoning_content: 'pienso' },
      { tool_calls: [{ index: 0, id: 'c1', extra_content: { firma: 'x' }, function: { name: 'make_move', arguments: '{"move":' } }] },
      { tool_calls: [{ index: 0, function: { arguments: `"${move}"}` } }] },
    ]
    const wire = chunks.map((delta) => `data: ${JSON.stringify({ choices: [{ delta }] })}\n\n`).join('') + 'data: {"choices":[],"usage":{"prompt_tokens":100,"completion_tokens":10,"total_tokens":130,"prompt_tokens_details":{"cached_tokens":40}}}\n\ndata: [DONE]\n\n'
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    for (let i = 0; i < wire.length; i += 37) res.write(wire.slice(i, i + 37))
    res.end()
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  const calls: unknown[] = []
  const spent: unknown[] = []
  let thoughts = ''
  const ctx = {
    config: { provider: 'x', model: 'demo', modelLabel: 'demo', effort: 'high', persona: '' }, cwd: '.', mcpUrl: '', systemPrompt: 'sistema',
    onUsage: (u) => { spent.push(u) },
    onThink: (t: string) => { thoughts += t },
    callTool: async (_n: string, args: any) => { calls.push(args.move); return args.move === 'e4' ? { text: 'ok' } : { text: 'ilegal', isError: true } },
  } satisfies AgentContext
  await openaiAgent(ctx, `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`, 'clave').turn('tu turno')
  server.close()
  assert.deepEqual(calls, ['e5', 'e4'])
  assert.equal(thoughts, 'piensopienso')
  // El razonamiento que Gemini deja fuera de completion_tokens se cuenta como salida.
  assert.deepEqual(spent, Array(2).fill({ input: 60, cacheRead: 40, cacheWrite: 0, output: 30, reasoning: 20 }))
  assert.equal(requests[0].reasoning_effort, 'high')
  assert.equal(requests[0].auth, 'Bearer clave')
  assert.deepEqual(requests[1].messages[2].tool_calls[0].extra_content, { firma: 'x' })
  assert.equal(requests[1].messages[3].content, 'ilegal')
})
