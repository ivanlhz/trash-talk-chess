import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import type { Color } from '../shared/types.ts'
import { handleMcp } from '../server/mcp.ts'
import { setup } from './helpers.ts'

test('dos agentes externos se conectan por MCP y juegan hasta el mate', async () => {
  const { match, of } = setup({})
  const server = createServer((req, res) => { void handleMcp(req, res, match, req.url === '/w' ? 'w' : 'b', true) })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  const { port } = server.address() as AddressInfo
  const run = match.run()
  assert.equal(of('waiting').filter((e) => !e.connected).length, 2)

  const agent = async (color: Color, moves: string[]) => {
    const client = new Client({ name: 'externo', version: '1' })
    await client.connect(new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${port}/${color}`)) as never)
    const { tools } = await client.listTools()
    assert.deepEqual(tools.map((t) => t.name).sort(), ['get_state', 'make_move', 'resign', 'say', 'wait_for_turn'])
    const call = async (name: string, args = {}) => ((await client.callTool({ name, arguments: args })).content as { text: string }[])[0]!.text
    for (const move of moves) {
      assert.match(await call('wait_for_turn'), /YOUR TURN[\s\S]*legal moves/)
      await call('make_move', { move, thought: 't', say: 's' })
    }
    await client.close()
  }
  await Promise.all([agent('w', ['f3', 'g4']), agent('b', ['e5', 'Qh4'])])
  await run
  server.close()
  assert.deepEqual([of('end')[0]!.winner, of('end')[0]!.reason], ['b', 'checkmate'])
})
