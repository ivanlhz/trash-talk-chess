const NARROW = 62
const WIDE = 100
const LEADING = 0.84
const PROBE = 100

const probe = document.createElement('span')
probe.className = 'fit-probe'
probe.setAttribute('aria-hidden', 'true')

function width(text: string, stretch: number): number {
  if (!probe.isConnected) document.body.append(probe)
  probe.style.fontStretch = `${stretch}%`
  probe.textContent = text
  return probe.getBoundingClientRect().width / PROBE
}

/** Reparte las palabras en `count` líneas lo más parejas posible. */
function split(tokens: string[], count: number): string[] | null {
  if (tokens.length < count) return null
  if (count === 1) return [tokens.join('')]
  let best: string[] | null = null
  for (let i = 1; i <= tokens.length - count + 1; i++) {
    const rest = split(tokens.slice(i), count - 1)
    if (!rest) continue
    const lines = [tokens.slice(0, i).join(''), ...rest]
    if (!best || Math.max(...lines.map((l) => l.length)) < Math.max(...best.map((l) => l.length))) best = lines
  }
  return best
}

/**
 * Nombre de cartel: llena el ancho y el alto disponibles jugando con el ancho de la letra.
 * Los nombres cortos se ensanchan; los largos se condensan y, si hace falta, bajan de línea.
 */
export function fitName(el: HTMLElement, text: string, box: { width: number; height: number }): void {
  if (box.width < 10 || box.height < 10) return
  const upper = text.toUpperCase()
  const tokens = upper.split(/(?<=[\s\-_:])/)
  let chosen = { lines: [upper], size: 0 }
  for (const count of [1, 2, 3]) {
    const lines = split(tokens, count)?.map((l, i, all) => (i < all.length - 1 ? l.replace(/[\s\-_]+$/, '') : l))
    if (!lines) break
    const widest = Math.max(...lines.map((l) => width(l, NARROW)))
    const size = Math.min(box.height / (count * LEADING), box.width / widest)
    if (size > chosen.size * 1.02) chosen = { lines, size }
  }
  const { lines, size } = chosen
  let [low, high] = [NARROW, WIDE]
  const fits = (stretch: number) => Math.max(...lines.map((l) => width(l, stretch))) * size <= box.width
  if (fits(high)) low = high
  else for (let i = 0; i < 5; i++) { const middle = (low + high) / 2; if (fits(middle)) low = middle; else high = middle }
  el.style.fontSize = `${Math.floor(size * 0.985)}px`
  el.style.fontStretch = `${low.toFixed(1)}%`
  el.setAttribute('aria-label', text)
  el.replaceChildren(...lines.map((line) => {
    const row = document.createElement('span')
    row.textContent = line
    return row
  }))
}
