import { chromium } from 'playwright-core'
export async function open({ w = 1280, h = 900, q = '', dpr = 1 } = {}) {
  const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] })
  const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: dpr })
  const seen = new Set()
  page.on('console', (m) => { if (seen.has(m.text())) return; seen.add(m.text()); if (['error', 'warning'].includes(m.type())) console.log('CONSOLA', m.type(), m.text().slice(0, 600), m.location().url) })
  page.on('pageerror', (e) => console.log('PAGEERROR', e.message))
  await page.goto(`http://127.0.0.1:5311/board-demo.html?bare&run=none${q}`)
  await page.waitForFunction(() => window.getBoard, null, { timeout: 20000 })
  await page.waitForTimeout(700)
  return { browser, page, shot: (name) => page.screenshot({ path: `out/${name}.png` }) }
}
// Amplía una zona (x,y,w,h en 0..1 del encuadre) renderizada a toda resolución.
export const zoom = (page, x, y, w, h) => page.evaluate(([x, y, w, h]) => {
  const b = getBoard(), c = b.rig.camera
  b.rig.camera.setViewOffset(1000, 1000, x * 1000, y * 1000, w * 1000, h * 1000); return
}, [x, y, w, h])
export const unzoom = (page) => page.evaluate(() => getBoard().rig.camera.clearViewOffset())
import { writeFileSync } from 'node:fs'
// Congela el bucle y dibuja fotogramas a tiempos exactos en una hoja de contactos.
export async function sheet(page, name, { fen, action, times, cols = 3, scale = 0.5 }) {
  const url = await page.evaluate(async ({ fen, action, times, cols, scale }) => {
    const b = getBoard()
    if (!b.frozen) { b.loop = () => {}; b.frozen = true; await new Promise((r) => setTimeout(r, 60)) }
    if (fen) load(fen)
    for (let i = 0; i < 80; i++) b.draw(0.05)
    const src = b.renderer.domElement, W = Math.round(src.width * scale), H = Math.round(src.height * scale)
    const out = document.createElement('canvas'); out.width = W * cols; out.height = H * Math.ceil(times.length / cols)
    const c = out.getContext('2d')
    void (0, eval)(`(${action})`)()
    let t = 0
    times.forEach((until, i) => {
      while (t < until - 1e-6) { const d = Math.min(1 / 60, until - t); b.draw(d); t += d }
      b.draw(0)
      const x = (i % cols) * W, y = Math.floor(i / cols) * H
      const g = c.createLinearGradient(x, y, x + W, y + H * 0.25)
      const s = getComputedStyle(document.body)
      g.addColorStop(0.5, s.getPropertyValue('--w')); g.addColorStop(0.5, s.getPropertyValue('--b'))
      c.fillStyle = g; c.fillRect(x, y, W, H)
      c.drawImage(src, x, y, W, H)
      c.fillStyle = '#fff'; c.font = '16px sans-serif'; c.fillText(until.toFixed(2) + ' s', x + 8, y + 20)
    })
    return out.toDataURL('image/jpeg', 0.9)
  }, { fen, action: action.toString(), times, cols, scale })
  writeFileSync(`out/${name}.jpg`, Buffer.from(url.split(',')[1], 'base64'))
}
