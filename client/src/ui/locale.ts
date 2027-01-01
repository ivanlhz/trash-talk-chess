export const english = (() => {
  try { return localStorage.getItem('ttc.locale') === 'en' } catch { return false }
})()
export const tr = (es: string, en: string): string => english ? en : es

export function switchLanguage(): void {
  localStorage.setItem('ttc.locale', tr('en', 'es'))
  location.reload()
}
