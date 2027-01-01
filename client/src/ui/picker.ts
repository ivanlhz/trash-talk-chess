import { tr } from './locale.ts'
import { soundButton } from './audio.ts'
import { fill, h } from './dom.ts'

export interface Option { id: string; label: string; detail?: string; accent?: string; disabled?: boolean }

interface PickerOptions {
  title: string
  /** Elemento que se cubre: la lista ocupa la esquina entera. */
  over: HTMLElement
  options: Option[]
  selected: string
  /** Texto del campo de búsqueda; sin él no hay buscador. */
  search?: string
  /** Acepta lo escrito aunque no esté en la lista. */
  free?: boolean
  onPick(option: Option): void
}

const plain = (text: string) => text.toLowerCase().normalize('NFD').replace(/\p{Diacritic}/gu, '')

/** Lista a pantalla de esquina. Usa <dialog>: foco atrapado y Escape vienen de serie. */
export function openPicker({ title, over, options, selected, search, free, onPick }: PickerOptions): void {
  const list = h('ul', { class: 'picker-list' })
  const input = search ? h('input', { class: 'picker-search', type: 'text', placeholder: search, 'aria-label': search, autocomplete: 'off', spellcheck: 'false' }) : null
  const dialog = h('dialog', { class: 'picker', 'aria-label': title },
    h('header', { class: 'picker-head' }, h('h2', {}, title), soundButton('mute'), h('button', { type: 'button', class: 'link', onclick: () => dialog.close() }, tr('Cerrar', 'Close'))),
    input, list)

  const choose = (option: Option) => { dialog.close(); onPick(option) }
  const row = (option: Option) => h('li', {}, h('button', {
    type: 'button', class: 'picker-option', style: option.accent ? `--accent:${option.accent}` : null,
    'aria-current': option.id === selected, 'aria-disabled': option.disabled,
    onclick: () => { if (!option.disabled) choose(option) },
  }, h('span', { class: 'picker-label' }, option.label), option.detail && h('span', { class: 'picker-detail' }, option.detail)))

  const paint = () => {
    const words = plain(input?.value ?? '').split(/\s+/).filter(Boolean)
    const found = options.filter((o) => { const text = plain(`${o.label} ${o.id}`); return words.every((w) => text.includes(w)) })
    const typed = input?.value.trim() ?? ''
    const rows = found.map(row)
    if (free && typed && !options.some((o) => o.id === typed)) rows.unshift(row({ id: typed, label: typed, detail: tr('Usar este nombre tal cual', 'Use this exact name') }))
    fill(list, ...(rows.length ? rows : [h('li', { class: 'picker-empty' }, free && !typed ? tr('Escribe el nombre exacto del modelo.', 'Enter the exact model name.') : tr('Nada coincide con esa búsqueda.', 'No results found.'))]))
  }

  const place = () => {
    const box = over.getBoundingClientRect()
    const whole = innerWidth < 900
    Object.assign(dialog.style, whole
      ? { left: '0', top: '0', width: '100%', height: '100%' }
      : { left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px`, height: `${box.height}px` })
  }

  input?.addEventListener('input', paint)
  dialog.addEventListener('keydown', (event) => {
    const buttons = [...list.querySelectorAll('button')]
    const at = buttons.indexOf(document.activeElement as HTMLButtonElement)
    if (event.key === 'ArrowDown') { event.preventDefault(); buttons[Math.min(at + 1, buttons.length - 1)]?.focus() }
    else if (event.key === 'ArrowUp') { event.preventDefault(); if (at <= 0 && input) input.focus(); else buttons[Math.max(0, at - 1)]?.focus() }
    else if (event.key === 'Enter' && document.activeElement === input) { event.preventDefault(); buttons.find((b) => !b.hasAttribute('aria-disabled'))?.click() }
  })
  dialog.addEventListener('click', (event) => { if (event.target === dialog) dialog.close() })
  addEventListener('resize', place)
  const opener = document.activeElement as HTMLElement | null
  dialog.addEventListener('close', () => { removeEventListener('resize', place); dialog.remove(); if (opener?.isConnected) opener.focus() })

  document.body.append(dialog)
  paint()
  place()
  dialog.showModal()
  const current = list.querySelector<HTMLElement>('[aria-current]')
  current?.scrollIntoView({ block: 'center' })
  if (input && matchMedia('(hover: hover)').matches) input.focus()
  else current?.focus()
}
