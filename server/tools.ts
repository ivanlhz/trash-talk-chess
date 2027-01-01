// Herramientas que ve cada jugador. Las mismas para MCP y para las API con function calling.
export const TOOLS = [
  {
    name: 'make_move',
    description: 'Play your move. Call it exactly once per turn, only when it is your turn.',
    inputSchema: {
      type: 'object',
      properties: {
        move: { type: 'string', description: 'Your move in SAN (Nf3, exd5, O-O, e8=Q) or UCI (g1f3).' },
        thought: {
          type: 'string',
          description: 'Your secret plan for this move, one vivid sentence, max 140 characters. Your opponent never sees it.',
        },
        say: { type: 'string', description: 'Your line in the table chat, 12 words at most. Follow the chat cue, stay in character and tease only completed moves, never plans.' },
      },
      required: ['move', 'thought', 'say'],
      additionalProperties: false,
    },
  },
  {
    name: 'get_state',
    description: 'Your colour, whose turn it is, board, FEN, legal moves, game history, chat and time.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'say',
    description: 'Say something extra to your opponent without moving. Optional and rarely needed: make_move already carries your line.',
    inputSchema: {
      type: 'object',
      properties: { text: { type: 'string', description: 'Max 140 characters.' } },
      required: ['text'],
      additionalProperties: false,
    },
  },
  {
    name: 'resign',
    description: 'Give up the game. Only when the position is completely hopeless.',
    inputSchema: {
      type: 'object',
      properties: { last_words: { type: 'string', description: 'Your farewell line, max 140 characters.' } },
      required: ['last_words'],
      additionalProperties: false,
    },
  },
] as const

/** Solo para agentes externos: los demás reciben el aviso de turno del árbitro. */
export const WAIT_TOOL = {
  name: 'wait_for_turn',
  description: 'Wait until it is your turn, then return the full state. If it returns "still waiting", call it again.',
  inputSchema: { type: 'object', properties: {}, additionalProperties: false },
} as const
