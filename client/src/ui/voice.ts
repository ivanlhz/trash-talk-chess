import type { Color, MatchConfig, PlayerInfo } from '../../../shared/types.ts'
import { h } from './dom.ts'
import { tr } from './locale.ts'

// Ritmo y tono siguen al personaje aunque cambie de color.
const profiles: Record<string, [number, number]> = {
  bocazas: [1.18, 1.1], maestro: [0.88, 0.85], poeta: [0.9, 1.14],
  villano: [0.82, 0.7], colega: [1.24, 1.3], serio: [1, 0.95],
}
const synth = window.speechSynthesis
let enabled = false

export function silence(): void { if (enabled) synth?.cancel() }

export function voiceButton(): HTMLButtonElement {
  const title = synth ? tr('Leer el pique en voz alta', 'Read banter aloud') : tr('Voces no disponibles', 'Speech unavailable')
  const button = h('button', { type: 'button', class: 'control voices', disabled: !synth, title, 'aria-label': title,
    'aria-pressed': 'false', onclick: () => {
      silence()
      enabled = !enabled
      button.setAttribute('aria-pressed', String(enabled))
    } }, tr('Voces', 'Voices'))
  return button
}

export function speak(line: { color: Color; text: string }, player: PlayerInfo, lang: MatchConfig['language']): void {
  if (!enabled || !synth || !line.text || document.hidden) return
  const utterance = new SpeechSynthesisUtterance(line.text)
  const [rate, pitch] = Object.hasOwn(profiles, player.persona) ? profiles[player.persona]! : [1, 1]
  utterance.lang = lang === 'es' ? 'es-ES' : 'en-US'
  const voices = synth.getVoices().filter(v => v.lang.toLowerCase().split(/[-_]/)[0] === lang)
  utterance.voice = voices[line.color === 'w' ? 0 : 1] ?? voices[0] ?? null
  utterance.rate = rate
  utterance.pitch = pitch + (line.color === 'w' ? 0.05 : -0.05)
  if (synth.pending) synth.cancel()
  synth.speak(utterance)
}
document.addEventListener('visibilitychange', () => { if (document.hidden) silence() })
