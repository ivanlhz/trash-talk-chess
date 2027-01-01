import { tr } from './locale.ts'
type Child = Node | string | number | null | undefined | false
type Props = Record<string, unknown>

/** Crea un elemento. Los textos entran siempre como nodos de texto, nunca como HTML. */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag)
  for (const [key, value] of Object.entries(props)) {
    if (value === null || value === undefined || value === false) continue
    if (key.startsWith('on')) el.addEventListener(key.slice(2), value as EventListener)
    else if (key === 'value') (el as HTMLInputElement).value = String(value)
    else el.setAttribute(key, value === true ? '' : String(value))
  }
  fill(el, ...children)
  return el
}

export function fill(el: Element, ...children: Child[]): void {
  el.replaceChildren(...children.filter((c) => c !== null && c !== undefined && c !== false).map((c) => (typeof c === 'number' ? String(c) : c as Node | string)))
}

export const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

export const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)')

export async function post(route: string, body: unknown = {}): Promise<any> {
  const response = await fetch(route, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  const data = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(data.error ?? tr('El árbitro no ha respondido.', 'The referee did not respond.'))
  return data
}
