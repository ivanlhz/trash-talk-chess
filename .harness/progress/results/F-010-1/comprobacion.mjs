import { open, zoom, unzoom } from './lib.mjs'
const check = (name, ok, extra = '') => console.log(ok ? 'OK ' : 'MAL', name, extra)
// La posición que muestran las piezas, leída de la escena, frente al FEN.
const state = (page) => page.evaluate(() => {
  const b = getBoard(), seen = {}
  let bad = 0
  for (const [sq, p] of b.pieces) {
    seen[sq] = p.color === 'w' ? p.type.toUpperCase() : p.type
    const x = sq.charCodeAt(0) - 97 - 3.5, z = 3.5 - (Number(sq[1]) - 1)
    if (Math.abs(p.x - x) + Math.abs(p.z - z) + Math.abs(p.lift) > 1e-6 || p.square !== sq || !p.root.parent || !p.root.visible) bad++
  }
  const want = {}
  for (const row of getChess().board()) for (const s of row) if (s) want[s.square] = s.color === 'w' ? s.type.toUpperCase() : s.type
  const orphan = b.scene.children.filter((o) => o.type === 'Group').length - 2 - b.pieces.size
  const keys = (o) => JSON.stringify(Object.entries(o).sort())
  return { same: keys(seen) === keys(want), bad, orphan }
})
const good = (s) => s.same && !s.bad && !s.orphan

const { browser, page } = await open({ w: 1000, h: 750 })
if (process.argv[2] !== 'corto') {
var kinds = await page.evaluate(async () => {
  let seed = 7
  const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647
  const kinds = { ep: 0, castle: 0, promo: 0, capture: 0, check: 0, mate: 0, plies: 0, mismatch: 0 }
  const { Chess } = await import('/node_modules/.vite/deps/chess__js.js').catch(() => ({}))
  for (let g = 0; g < 25; g++) {
    load()
    for (let i = 0; i < 160 && !getChess().isGameOver(); i++) {
      const moves = getChess().moves({ verbose: true })
      const rare = moves.filter((m) => m.isEnPassant() || m.promotion || m.isKingsideCastle() || m.isQueensideCastle())
      const m = rare.length && rnd() < 0.7 ? rare[Math.floor(rnd() * rare.length)] : moves[Math.floor(rnd() * moves.length)]
      if (m.isEnPassant()) kinds.ep++
      if (m.promotion) kinds.promo++
      if (m.san.startsWith('O-O')) kinds.castle++
      if (m.captured) kinds.capture++
      play(m.san)
      if (rnd() < 0.5) getBoard().draw(rnd() * 0.5)
      kinds.plies++
      if (getChess().isCheck()) kinds.check++
      if (getChess().isCheckmate()) kinds.mate++
    }
    getBoard().timeline.finish()
    const seen = [...getBoard().pieces].map(([s, p]) => s + p.color + p.type).sort().join()
    const want = getChess().board().flat().filter(Boolean).map((s) => s.square + s.color + s.type).sort().join()
    if (seen !== want) kinds.mismatch++
  }
  return kinds
})
check('25 partidas aleatorias coinciden con el FEN', kinds.mismatch === 0, JSON.stringify(kinds))
check('piezas en su sitio y sin huérfanas', good(await state(page)), JSON.stringify(await state(page)))
// 2. setPosition corta la animación y resuelve la promesa.
var r = await page.evaluate(async () => {
  load(); const p = play('e4'); await new Promise((r) => setTimeout(r, 150)); const t = performance.now()
  load('8/5k2/6p1/6P1/8/2K5/8/8 w - - 0 1'); await p; return performance.now() - t
})
check('setPosition corta y resuelve', r < 50 && good(await state(page)), `${r.toFixed(0)} ms`)
// 3. Duraciones reales.
for (const [name, fen, san] of [['peón', undefined, 'e4'], ['caballo', undefined, 'Nf3'], ['captura', 'r1bqkb1r/ppp2ppp/2n2n2/3p4/2BPP3/5N2/PPP2PPP/RNBQK2R w KQkq - 0 6', 'exd5'], ['enroque', 'r1bqk1nr/pppp1ppp/2n5/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4', 'O-O'], ['coronación', '8/2k3P1/8/8/3p4/8/5K2/8 w - - 0 1', 'g8=Q'], ['mate', 'r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4', 'Qxf7#']]) {
  const ms = await page.evaluate(async ([fen, san]) => { load(fen); const t = performance.now(); await play(san); return performance.now() - t }, [fen, san])
  check(`duración ${name}`, ms < 1500 && good(await state(page)), `${ms.toFixed(0)} ms`)
}
for (const args of [['w', 'checkmate'], ['b', 'time'], [null, 'stalemate'], [null, 'stopped']]) {
  const ms = await page.evaluate(async (a) => { load(getChess().fen()); const t = performance.now(); await getBoard().finish(...a); return performance.now() - t }, args)
  check(`final ${args.join(' ')}`, ms < 1300, `${ms.toFixed(0)} ms`)
}
r = await page.evaluate(async () => { load(); const t = performance.now(); await getBoard().intro(); return performance.now() - t })
check('entrada', r < 2000 && good(await state(page)), `${r.toFixed(0)} ms`)
// 4. Rendimiento.
var perf = await page.evaluate(async () => {
  load('r1bqkb1r/ppp2ppp/2n2n2/3p4/2BPP3/5N2/PPP2PPP/RNBQK2R w KQkq - 0 6'); void play('exd5')
  const gaps = []; let last = performance.now()
  await new Promise((done) => { const f = (t) => { gaps.push(t - last); last = t; gaps.length < 180 ? requestAnimationFrame(f) : done() }; requestAnimationFrame(f) })
  gaps.shift(); gaps.sort((a, b) => a - b)
  const g = getBoard().renderer.info
  const gl = getBoard().renderer.getContext(), px = new Uint8Array(4), t = performance.now()
  for (let i = 0; i < 60; i++) { getBoard().draw(0.016); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px) }
  return { median: gaps[90], p95: gaps[170], cpuGpuPorFotograma: (performance.now() - t) / 60, calls: g.render.calls, tris: g.render.triangles }
})
check('fotogramas', perf.median < 17.5, JSON.stringify(perf))
// 5. Pestaña oculta (visibilidad simulada) y sin fotogramas.
r = await page.evaluate(async () => {
  load(); const p = play('e4')
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => true })
  document.dispatchEvent(new Event('visibilitychange')); const t = performance.now(); await p
  await play('e5'); await getBoard().finish('w', 'resign'); await getBoard().intro()
  const ms = performance.now() - t; delete document.hidden; return ms
})
check('oculta: todo se resuelve', r < 100, `${r.toFixed(0)} ms`)
r = await page.evaluate(async () => { load(); const b = getBoard(), loop = b.loop; b.loop = () => {}; await new Promise((r) => setTimeout(r, 50)); const t = performance.now(); await play('e4'); const ms = performance.now() - t; b.loop = loop; requestAnimationFrame(loop); return ms })
check('sin fotogramas: temporizador', r < 1600 && good(await state(page)), `${r.toFixed(0)} ms`)
}
for (const [w, h] of [[380, 400], [380, 700], [1600, 500], [900, 900]]) {
  await page.setViewportSize({ width: w, height: h }); await page.waitForTimeout(150)
  const worst = await page.evaluate(() => {
    const b = getBoard(), V = b.rig.camera.position.constructor; let worst = 0
    const cv = b.renderer.domElement, sized = Math.abs(cv.clientWidth - innerWidth) < 1
    load('r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4'); void play('Qxf7#')
    for (let i = 0; i < 1500; i++) {
      if (i === 700) b.setView('top'); if (i === 1100) b.setView('cinema')
      if (i % 90 === 0) b.rig.punch(1.5, i % 180 ? 1 : -1)
      b.draw(0.02); b.rig.camera.updateMatrixWorld()
      for (const x of [-4.56, 4.56]) for (const z of [-4.56, 4.56]) for (const y of [-0.46, 0.03]) { const p = new V(x, y, z).project(b.rig.camera); worst = Math.max(worst, Math.abs(p.x), Math.abs(p.y)) }
    }
    return { worst, sized }
  })
  check(`encuadre ${w}x${h}`, worst.worst <= 1 && worst.sized, `borde máximo ${worst.worst.toFixed(3)} (1 = filo del lienzo)`)
}
// 7. dispose.
r = await page.evaluate(() => { const b = getBoard(), gl = b.renderer.getContext(); load(); let done = false; const p = play('e4').then(() => { done = true }); b.dispose(); b.dispose(); return { mem: b.renderer.info.memory, lost: gl.isContextLost(), canvas: document.querySelectorAll('canvas').length } }).catch((e) => e.message)
check('dispose', r.lost && r.canvas === 0, JSON.stringify(r))
await page.waitForTimeout(900)
await browser.close()

const s = await open({ q: '&still', w: 1000, h: 750 })
r = await s.page.evaluate(async () => { load('r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4'); const t = performance.now(); await play('Qxf7#'); await getBoard().finish('w', 'checkmate'); getBoard().showQuality('brilliant', 'f7'); return performance.now() - t })
check('movimiento reducido', r < 50, `${r.toFixed(0)} ms`)
await s.page.waitForTimeout(200); await s.shot('still-1'); await s.page.waitForTimeout(1500); await s.shot('still-2')
await s.browser.close()
