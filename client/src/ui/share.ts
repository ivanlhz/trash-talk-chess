import type { LoggedEvent } from '../../../shared/types.ts'
import { pack, unpack } from '../../../shared/spectator.ts'
import { h } from './dom.ts'
import { tr } from './locale.ts'

export const spectator = document.documentElement.hasAttribute('data-replay')

export async function share(events: LoggedEvent[]): Promise<void> {
  const title = tr('Compartir partida', 'Share game')
  const result = h('p', { role: 'status' }, tr('Preparando…', 'Preparing…'))
  const buttons = h('div', { class: 'sheet-actions' })
  const dialog = h('dialog', { class: 'share-game', 'aria-label': title },
    h('h2', {}, title),
    h('p', {}, tr('Incluye nombres, jugadas, análisis y chat. Los planes y costes se quedan aquí.',
      'Includes names, moves, analysis and chat. Plans and costs stay private.')),
    result, buttons, h('button', { class: 'link', onclick: () => dialog.close() }, tr('Cerrar', 'Close')))
  document.body.append(dialog)
  dialog.onclose = () => dialog.remove()
  dialog.showModal()
  try {
    const data = await pack(events)
    await unpack(data)
    const target = new URL(import.meta.env.VITE_VIEWER_URL || 'watch.html', location.href)
    if (!['http:', 'https:'].includes(target.protocol)) throw Error()
    target.hash = data
    const local = ['127.0.0.1', 'localhost', '[::1]'].includes(target.hostname)
    result.textContent = local ? tr('Enlace local. Para otro equipo, envía el HTML.', 'Local link. Send the HTML file to watch elsewhere.')
      : tr('Cualquiera con el enlace puede ver la partida.', 'Anyone with the link can watch this game.')
    const link = h('input', { readonly: true, value: target.href, 'aria-label': tr('Enlace', 'Link'), onclick: () => link.select() })
    result.after(link)
    const copy = h('button', { class: 'go go-small', onclick: async () => {
      try { await navigator.clipboard.writeText(target.href); copy.textContent = tr('Copiado', 'Copied') }
      catch { link.select(); copy.textContent = tr('Copia manual', 'Copy manually') }
    } }, tr('Copiar enlace', 'Copy link'))
    const save = h('button', { class: 'plain', onclick: async () => {
      try {
        const response = await fetch('watch.html')
        const html = await response.text()
        if (!response.ok || !html.includes('data-replay=""')) throw Error()
        const file = html.replace('data-replay=""', 'data-replay="' + data + '"')
        const url = URL.createObjectURL(new Blob([file], { type: 'text/html' }))
        h('a', { href: url, download: 'trash-talk-chess.html' }).click()
        setTimeout(() => URL.revokeObjectURL(url), 5000)
      } catch { result.textContent = tr('Compila el visor con bun run build.', 'Build the viewer with bun run build.') }
    } }, tr('Descargar HTML', 'Download HTML'))
    buttons.append(copy, save)
  } catch { result.textContent = tr('No se pudo compartir esta partida.', 'Unable to share this game.') }
}
