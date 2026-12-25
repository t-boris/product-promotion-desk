// Conversion between the channel settings and the text the settings form edits.

import type { AutoCategory, ChannelSettings } from '../../../../shared/types'

export interface SettingsDraft {
  languages: string
  style: string
  topics: string
  queries: string
  checkIntervalMin: string
  lookBackDays: string
  perHour: string
  perDay: string
  thanks: boolean
  faq: boolean
  digestOn: boolean
  digestTime: string
  notifications: boolean
  /** The channel's own place of posts; empty: the product's, else the application's (DEC-002). */
  location: string
}

const splitList = (text: string): string[] =>
  text
    .split(/[\n,]/)
    .map((s) => s.trim())
    .filter(Boolean)

export function toDraft(settings: ChannelSettings): SettingsDraft {
  return {
    languages: settings.languages.join(', '),
    style: settings.style,
    topics: settings.topics.join('\n'),
    queries: settings.queries.join('\n'),
    checkIntervalMin: String(settings.checkIntervalMin),
    lookBackDays: String(settings.lookBackDays),
    perHour: String(settings.limits.perHour),
    perDay: String(settings.limits.perDay),
    thanks: settings.autoCategories.includes('thanks'),
    faq: settings.autoCategories.includes('faq'),
    digestOn: settings.digestTime !== null,
    digestTime: settings.digestTime ?? '09:00',
    notifications: settings.notifications,
    location: settings.location ?? ''
  }
}

function wholeNumber(text: string): number | null {
  return /^\d+$/.test(text.trim()) ? Number(text.trim()) : null
}

/** The most the core accepts (one week); the same number as the core's, shown at the field so the core's refusal is never the first the owner hears of it. */
const MAX_INTERVAL_MIN = 7 * 24 * 60

/** The settings this form owns: everything except the content mix and the posting times, which have their own cards and are never touched by this form's patch. */
export type ParsedSettings = { ok: true; settings: Omit<ChannelSettings, 'mix' | 'postingSlots'> } | { ok: false; error: string }

type Schedule = Pick<ChannelSettings, 'checkIntervalMin' | 'lookBackDays'>

/** How often the channel is checked and how far back its first look goes, or what is wrong with them. */
function parseSchedule(draft: SettingsDraft): { ok: true; schedule: Schedule } | { ok: false; error: string } {
  const interval = wholeNumber(draft.checkIntervalMin)
  if (interval === null || interval < 5) return { ok: false, error: 'Check interval must be a whole number of at least 5 minutes.' }
  if (interval > MAX_INTERVAL_MIN) return { ok: false, error: 'Check at least once a week (10080 minutes).' }
  const lookBackDays = wholeNumber(draft.lookBackDays)
  if (lookBackDays === null || lookBackDays > 30) return { ok: false, error: 'The first look goes back a whole number of days, 0 to 30.' }
  return { ok: true, schedule: { checkIntervalMin: interval, lookBackDays } }
}

function autoCategoriesOf(draft: SettingsDraft): AutoCategory[] {
  return [...(draft.thanks ? (['thanks'] as const) : []), ...(draft.faq ? (['faq'] as const) : [])]
}

/** Quick checks for a clear message at the field; the core validates everything again. */
export function fromDraft(draft: SettingsDraft): ParsedSettings {
  const parsed = parseSchedule(draft)
  if (!parsed.ok) return parsed
  const perHour = wholeNumber(draft.perHour)
  const perDay = wholeNumber(draft.perDay)
  if (perHour === null || perDay === null) return { ok: false, error: 'Limits must be whole numbers, zero or more.' }
  const languages = splitList(draft.languages)
  if (languages.length === 0) return { ok: false, error: 'Enter at least one language, for example en.' }
  if (draft.digestOn && !/^([01]\d|2[0-3]):[0-5]\d$/.test(draft.digestTime)) return { ok: false, error: 'Enter the summary time as HH:MM.' }
  return {
    ok: true,
    settings: {
      languages,
      style: draft.style.trim(),
      topics: splitList(draft.topics),
      queries: splitList(draft.queries),
      ...parsed.schedule,
      limits: { perHour, perDay },
      autoCategories: autoCategoriesOf(draft),
      digestTime: draft.digestOn ? draft.digestTime : null,
      notifications: draft.notifications,
      location: draft.location.trim() || null
    }
  }
}
