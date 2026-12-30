import test from 'node:test'
import assert from 'node:assert/strict'
import { chatCue, revealsIdentity, TOPICS, type ChatLine } from '../server/prompts.ts'
import { play, setup } from './helpers.ts'

test('mate del loco: ganan las negras y el orden de turnos es correcto', async () => {
  const { match, of } = setup({ w: play('f3', 'g4'), b: play('e5', 'Qh4#') })
  await match.run()
  assert.deepEqual(of('move').map((m) => m.san), ['f3', 'e5', 'g4', 'Qh4#'])
  assert.deepEqual([of('end')[0]!.winner, of('end')[0]!.reason], ['b', 'checkmate'])
})

test('cinco jugadas ilegales pierden la partida', async () => {
  const replies: string[] = []
  const { match, of } = setup({ b: play(), w: async (ctx) => { replies.push((await ctx.callTool('make_move', { move: 'e5' })).text) } })
  // Tres respuestas sin mover perderían antes por silencio: se insiste dentro del mismo turno.
  const stubborn = setup({ b: play(), w: async (ctx) => { for (let i = 0; i < 5; i++) replies.push((await ctx.callTool('make_move', { move: 'e5' })).text) } })
  await stubborn.match.run()
  assert.equal(stubborn.of('illegal').length, 5)
  assert.deepEqual([stubborn.of('end')[0]!.winner, stubborn.of('end')[0]!.reason], ['b', 'illegal'])
  assert.match(replies[0]!, /Legal moves: .*e4/)
  await match.run()
  assert.equal(of('end')[0]!.reason, 'silence')
})

test('no se puede mover fuera de turno ni mover dos veces', async () => {
  const results: (boolean | undefined)[] = []
  const { match } = setup({
    w: async (ctx) => {
      results.push((await match.callTool('b', 'make_move', { move: 'e5' })).isError)
      results.push((await ctx.callTool('make_move', { move: 'e4' })).isError)
      results.push((await ctx.callTool('make_move', { move: 'd4' })).isError)
    },
    b: async (ctx) => { await ctx.callTool('resign', { last_words: 'Hasta aquí' }) },
  })
  await match.run()
  assert.deepEqual(results, [true, undefined, true])
})

test('un fallo técnico pausa y se puede reintentar sin perder', async () => {
  let failed = false
  const { match, of } = setup({
    w: async (ctx) => {
      if (!failed) { failed = true; throw new Error('límite de uso') }
      await ctx.callTool('make_move', { move: 'e4' })
    },
    b: async (ctx) => { await ctx.callTool('resign', { last_words: 'adiós' }) },
  })
  const run = match.run()
  await new Promise((r) => setTimeout(r, 30))
  assert.equal(of('paused')[0]!.message, 'límite de uso')
  match.resume()
  await run
  assert.equal(of('resumed').length, 1)
  assert.deepEqual([of('end')[0]!.winner, of('end')[0]!.lastWords], ['w', 'adiós'])
})

test('cae la bandera', async () => {
  const { match, of } = setup({ w: () => new Promise(() => {}), b: play() }, { moveSeconds: 1 })
  await match.run()
  assert.deepEqual([of('end')[0]!.winner, of('end')[0]!.reason], ['b', 'time'])
})

test('los jueces deciden al llegar al límite', async () => {
  const { match, of } = setup({ w: play('e4'), b: play('e5') }, { maxMoves: 1 }, 400)
  await match.run()
  assert.deepEqual([of('end')[0]!.winner, of('end')[0]!.reason], ['w', 'judges'])
})

test('captura al paso, enroque y coronación informan de lo necesario', async () => {
  const { match, of } = setup({ w: play('e4', 'e5', 'exd6', 'dxc7', 'cxb8=Q', 'Nf3', 'Be2', '0-0'), b: play('a6', 'd5', 'a5', 'a4', 'h6', 'h5', 'h4', 'h3') }, { maxMoves: 8 })
  await match.run()
  const moves = of('move')
  assert.equal(moves.find((m) => m.san === 'exd6')!.capturedSquare, 'd5')
  assert.equal(moves.find((m) => m.san.startsWith('cxb8'))!.promotion, 'q')
  assert.equal(moves.find((m) => m.san === 'O-O')!.castle, 'k')
})

test('el rival nunca ve el pensamiento secreto, pero sí la frase', async () => {
  let seen = ''
  const { match } = setup({ w: play('e4'), b: async (ctx, prompt) => { seen = prompt; await ctx.callTool('resign', {}) } })
  await match.run()
  assert.doesNotMatch(seen, /plan secreto/)
  assert.match(seen, /Opponent: "hola"/)
})

test('ningún jugador puede saber contra quién juega', async () => {
  let prompt = ''
  let system = ''
  const { match, of } = setup({
    w: async (ctx) => { await ctx.callTool('make_move', { move: 'e4', thought: 't', say: 'Saluda a los de OpenAI' }) },
    b: async (ctx, p) => {
      prompt = p
      system = ctx.systemPrompt
      assert.equal((await ctx.callTool('say', { text: '¿Eres una IA?' })).isError, true)
      await ctx.callTool('resign', {})
    },
  })
  await match.run()
  assert.doesNotMatch(prompt + system, /openai|blancas|negras|language model|\bAI\b|audience/i)
  assert.equal(of('move')[0]!.say, '')
  assert.equal(of('chat').length, 0)
})

test('el filtro de identidad no censura el ajedrez', () => {
  for (const line of ['Qué bonita diagonal tenía tu alfil', 'Vaya siciliana más triste', 'El robo del siglo: tu torre', 'Hacia el rey, sin prisa']) assert.equal(revealsIdentity(line), false, line)
  for (const line of ['Típico de una IA.', 'Los de Anthropic sabéis más', 'You are just an LLM', 'GPT-6 no ve esto', 'Te sobran tokens']) assert.equal(revealsIdentity(line), true, line)
})

test('la jugada nula no pasa el turno: cuenta como falta', async () => {
  const { match, of } = setup({ w: async (ctx) => { assert.equal((await ctx.callTool('make_move', { move: '--' })).isError, true); await ctx.callTool('resign', {}) }, b: play() })
  await match.run()
  assert.equal(of('move').length, 0)
  assert.equal(of('illegal').length, 1)
})

test('reintentar tras una pausa no gasta el reloj, aunque el agente tarde en arrancar', async () => {
  let calls = 0
  const { match, of } = setup({
    w: async (ctx) => { if (++calls === 1) throw new Error('corte'); await ctx.callTool('make_move', { move: 'e4' }) },
    b: async (ctx) => { await ctx.callTool('resign', {}) },
  }, { moveSeconds: 1 }, 0, () => (calls ? 700 : 0))
  const run = match.run()
  await new Promise((r) => setTimeout(r, 1200))
  match.resume()
  await run
  assert.deepEqual([of('end')[0]!.winner, of('end')[0]!.reason], ['w', 'resign'])
  assert.ok(of('move')[0]!.ms < 500)
})

test('un jugador no agota el cupo de charla del otro', async () => {
  const { match, of } = setup({
    w: play('e4'),
    b: async (ctx) => {
      for (const text of ['uno', 'dos', 'tres']) await match.callTool('w', 'say', { text })
      assert.equal((await ctx.callTool('say', { text: 'mío' })).isError, undefined)
      await ctx.callTool('resign', {})
    },
  })
  await match.run()
  assert.equal(of('chat').filter((c) => c.color === 'b').length, 1)
})

test('el filtro detecta nombres de los modelos, siglas con puntos y sinónimos', () => {
  const names = ['Opus 5.6', 'claude-opus-5-6', 'GPT-6-Luna']
  for (const line of ['Buena jugada, Opus', 'Eres un robot', 'Soy una máquina', 'Eres una I.A.', 'You are an A.I. too', 'Ay, Luna, qué mal', '¿Eres humano?']) assert.equal(revealsIdentity(line, names), true, line)
  for (const line of ['A medio camino del mate', 'Juegas con el freno puesto', 'Tu flanco es un colador. A mí me gusta', 'No hay plan B. Adiós']) assert.equal(revealsIdentity(line, names), false, line)
})

test('el filtro cubre programas, entrenamiento, versiones pegadas y nombres cortos', () => {
  const names = ['GPT-6-Sol', 'Opus 5.6']
  for (const line of ['¿Eres un programa?', 'Tus datos de entrenamiento fallan', 'Eres un motor de ajedrez', 'Kimi no ve esto', 'Llama no ve esto', 'Opus5 falla', 'ChatGPT5 falla', 'Claude4 no lo ve', 'Gemini3 no lo ve', 'Ay, Sol']) assert.equal(revealsIdentity(line, names), true, line)
  for (const line of ['So do I. A pawn falls next.', 'Mi dama es el motor del ataque', 'Me llaman el muro', 'La llama de mi ataque', 'Lo tenía programado desde la apertura', 'Tu enroque es una llamada de auxilio']) assert.equal(revealsIdentity(line, names), false, line)
})

test('si la sesión que falló acaba moviendo, la partida sigue sola', async () => {
  const { match, of } = setup({
    w: async (ctx) => { setTimeout(() => void ctx.callTool('make_move', { move: 'e4' }), 60); throw new Error('corte') },
    b: async (ctx) => { await ctx.callTool('resign', {}) },
  })
  await match.run()
  assert.equal(of('resumed').length, 1)
  assert.equal(of('end')[0]!.winner, 'w')
})

test('a quien sigue llamando a herramientas después de mover se le corta la respuesta', async () => {
  let calls = 0
  const { match, of } = setup({
    w: async (ctx) => {
      if (match.log.some((e) => e.type === 'move')) return void await ctx.callTool('resign', {})
      await ctx.callTool('make_move', { move: 'e4' })
      while (calls < 500) { calls++; await ctx.callTool('get_state', {}); await new Promise((r) => setTimeout(r, 5)) }
    },
    b: play('e5'),
  })
  const begun = Date.now()
  await match.run()
  assert.ok(Date.now() - begun < 1500, 'no espera al bucle')
  assert.equal(of('end')[0]!.reason, 'resign')
  calls = 500
})

test('la charla va por turnos: uno pregunta, el otro responde, el primero reacciona y se cambian', async () => {
  const cues: string[] = []
  const lines = { ASK: '¿Playa o montaña?', ANSWER: 'Montaña.', REACT: 'Qué poco gusto.' }
  const talk = (...moves: string[]) => async (ctx: { callTool(name: string, args: Record<string, unknown>): Promise<unknown> }, prompt: string) => {
    const cue = /^Chat cue for "say": (ASK|ANSWER|REACT)/m.exec(prompt)![1] as keyof typeof lines
    cues.push(cue)
    await ctx.callTool('make_move', { move: moves.shift(), thought: 't', say: lines[cue] })
  }
  const { match } = setup({ w: talk('e4', 'Nf3', 'Bc4', 'd3'), b: talk('e5', 'Nc6', 'Nf6', 'd6') }, { maxMoves: 4 })
  await match.run()
  assert.deepEqual(cues, ['ASK', 'ANSWER', 'REACT', 'ASK', 'ANSWER', 'REACT', 'ASK', 'ANSWER'])
})

test('si una frase no se entrega, la charla sigue con otra pregunta', () => {
  const chat: ChatLine[] = [{ color: 'w', text: '¿Té o café?' }]
  assert.equal(chatCue(chat, 'w'), 'ASK')
  assert.equal(chatCue([...chat, { color: 'b', text: 'Café.' }, { color: 'w', text: 'Bien.' }], 'b'), 'ASK')
})

test('hablar de máquinas de café o de la luna no delata a nadie', () => {
  const names = ['GPT-6 Luna', 'GPT-6 Sol']
  for (const line of ['La máquina de café, sin duda.', 'Viajar en una máquina del tiempo.', 'La luna, siempre la luna.', 'El sol y una siesta.', 'The coffee machine.']) assert.equal(revealsIdentity(line, names), false, line)
  for (const line of ['Eres una máquina de ajedrez', 'Qué máquina', 'You are a machine', 'Hola, Luna', 'Ay, Sol', 'luna']) assert.equal(revealsIdentity(line, names), true, line)
})

test('los temas salen todos y ninguno choca con el filtro de identidad', () => {
  assert.notEqual(TOPICS.length % 3, 0)
  assert.equal(new Set(TOPICS).size, TOPICS.length)
  for (const topic of TOPICS) assert.equal(revealsIdentity(topic), false, topic)
})
