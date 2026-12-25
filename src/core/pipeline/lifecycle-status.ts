// What the menu-bar item shows while every window is closed (REQ-005: status and pause stay reachable).
// Kept free of Electron so the wording and the rules are testable; src/main/tray.ts only renders this model.

import { APP_NAME } from '../../shared/app-name'
import { pluralRu, type UiLanguage } from '../../shared/language'
import type { AutomationState } from '../../shared/types'

export interface TrayModel {
  /**
   * Text next to the menu-bar icon: only what the icon cannot say, the pause and the attention count. Without an icon (it could not be loaded) it starts
   * with the application's one name (BUG-051), so the item is never an empty gap in the menu bar.
   */
  title: string
  tooltip: string
  /** Disabled first line of the menu. */
  statusLine: string
  attentionLine: string | null
  pauseLabel: string
  openLabel: string
  quitLabel: string
}

/** The sentences of the menu-bar item in one language. */
interface TrayWords {
  paused: string
  starting: string
  running: string
  runningWith(activeRuns: number): string
  attention(count: number): string
  /** The pause as it stands in the title, next to the icon. */
  pauseMark: string
  resume: string
  pause: string
  open: string
  quit: string
}

const WORDS: Record<UiLanguage, TrayWords> = {
  en: {
    paused: 'Automation paused',
    starting: 'Automation starting',
    running: 'Automation running',
    runningWith: (activeRuns) => `Automation running (${activeRuns} active)`,
    attention: (count) => `${count} ${count === 1 ? 'item needs' : 'items need'} attention`,
    pauseMark: 'paused',
    resume: 'Resume automation',
    pause: 'Pause automation',
    open: `Open ${APP_NAME}`,
    quit: `Quit ${APP_NAME}`
  },
  ru: {
    paused: 'Автоматизация на паузе',
    starting: 'Запуск автоматизации',
    running: 'Автоматизация работает',
    runningWith: (activeRuns) => `Автоматизация работает (${activeRuns} активн.)`,
    attention: (count) => `${count} ${pluralRu(count, 'элемент требует', 'элемента требуют', 'элементов требуют')} внимания`,
    pauseMark: 'пауза',
    resume: 'Возобновить автоматизацию',
    pause: 'Пауза автоматизации',
    open: `Открыть ${APP_NAME}`,
    quit: `Завершить ${APP_NAME}`
  }
}

function statusLineOf(state: AutomationState, words: TrayWords): string {
  if (state.paused) return words.paused
  if (!state.running) return words.starting
  return state.activeRuns > 0 ? words.runningWith(state.activeRuns) : words.running
}

function titleOf(paused: boolean, attentionCount: number, hasIcon: boolean, words: TrayWords): string {
  const parts = hasIcon
    ? [paused ? words.pauseMark : '', attentionCount > 0 ? String(attentionCount) : '']
    : [APP_NAME, paused ? `(${words.pauseMark})` : '', attentionCount > 0 ? `· ${attentionCount}` : '']
  return parts.filter(Boolean).join(' ')
}

export function describeTray(state: AutomationState, attentionCount: number, hasIcon = true, language: UiLanguage = 'en'): TrayModel {
  const words = language === 'ru' ? WORDS.ru : WORDS.en
  const statusLine = statusLineOf(state, words)
  const attentionLine = attentionCount > 0 ? words.attention(attentionCount) : null
  return {
    title: titleOf(state.paused, attentionCount, hasIcon, words),
    tooltip: [APP_NAME, statusLine, attentionLine].filter(Boolean).join(' - '),
    statusLine,
    attentionLine,
    pauseLabel: state.paused ? words.resume : words.pause,
    openLabel: words.open,
    quitLabel: words.quit
  }
}
