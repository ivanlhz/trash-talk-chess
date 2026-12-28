import type { IncomingMessage, ServerResponse } from 'node:http'
import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js'
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js'
import type { Color } from '../shared/types.ts'
import type { Match } from './match.ts'
import { TOOLS, WAIT_TOOL } from './tools.ts'

/** El token de la URL ya decide partida y color: no hay forma de mover las piezas del rival. */
export async function handleMcp(req: IncomingMessage, res: ServerResponse, match: Match, color: Color, external: boolean): Promise<void> {
  // Sin sesión no hay avisos del servidor: el canal GET no se usa.
  if (req.method !== 'POST') { res.writeHead(405, { allow: 'POST' }).end(); return }
  const server = new Server({ name: 'chess_table', version: '1.0.0' }, {
    capabilities: { tools: {} },
    instructions: external ? match.systemPrompt(color) : 'Chess referee. Use make_move when it is your turn.',
  })
  server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: external ? [WAIT_TOOL, ...TOOLS] : [...TOOLS] }) as never)
  server.setRequestHandler(CallToolRequestSchema, async ({ params }) => {
    const { text, isError } = await match.callTool(color, params.name, params.arguments ?? {})
    return { content: [{ type: 'text', text }], isError }
  })
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })
  await server.connect(transport as never)
  try {
    const chunks: Buffer[] = []
    for await (const chunk of req) chunks.push(chunk as Buffer)
    const headers = new Headers()
    for (const [name, value] of Object.entries(req.headers)) if (typeof value === 'string') headers.set(name, value)
    match.connect(color)
    const response = await transport.handleRequest(new Request(`http://127.0.0.1${req.url}`, { method: 'POST', headers, body: Buffer.concat(chunks) }))
    const body = Buffer.from(await response.arrayBuffer())
    // Sin content-length a propósito: algún antivirus con escudo web reescribe las respuestas MCP
    // locales como «chunked» sin trocear el cuerpo. Enviadas ya troceadas llegan intactas.
    const type = response.headers.get('content-type')
    res.writeHead(response.status, type ? { 'content-type': type } : {})
    if (body.length) res.write(body)
    res.end()
  } finally {
    await server.close()
  }
}
