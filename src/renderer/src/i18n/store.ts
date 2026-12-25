// Core/IPC synchronization for interface language (mirrors theme.ts).
// Separated from state.ts so pure UI primitives (`ui.tsx`) can read the active locale in Node tests
// without importing `transport.ts` (which expects `window`).
import { noteProblem } from '../../../shared/problems'
import type { UiLanguage } from '../../../shared/language'
import { transport } from '../transport'
import { adoptLanguageSettings, getLanguage, previewLanguage, readLanguageHint, showLanguage } from './state'

let started = false

/** Re-reads settings from the core (restores the confirmed choice after an error or syncs from another window). */
export async function refreshLanguage(): Promise<void> {
  try {
    adoptLanguageSettings(await transport.invoke('app.settings.get', undefined))
  } catch (error) {
    // The core did not answer: the current choice stays.
    noteProblem('window', 'The language was not read again', error)
  }
}

/** Switches the interface language live and saves it in the core settings. */
export async function setLanguage(lang: UiLanguage): Promise<void> {
  if (lang === getLanguage()) return
  previewLanguage(lang)
  try {
    const saved = await transport.invoke('app.settings.update', { language: lang })
    adoptLanguageSettings(saved)
  } catch (error) {
    void refreshLanguage()
    throw error
  }
}

/** Applies the cached hint synchronously and stays synced with core settings. Call once before the first render. */
export function startLanguage(): void {
  if (started) return
  started = true
  showLanguage(readLanguageHint())
  transport.subscribe((event) => {
    if (event.type === 'changed' && event.scope === 'settings') void refreshLanguage()
  })
  void refreshLanguage()
}
