// Validation of channel settings (REQ-003 limits, REQ-005 digest). Throws ApiError('invalid_input') with a message
// the person can act on.

import { ApiError } from '../../shared/api'
import { MAX_LOCATION_LENGTH, cleanLocation } from '../../shared/post-location'
import { MAX_POSTING_SLOTS, isPostingSlot, normalizeSlots, type PostingSlot } from '../../shared/schedule'
import type { AutoCategory, ChannelLimits, ChannelSettings, MixKind, MixSetting } from '../../shared/types'

export const MIN_CHECK_INTERVAL_MIN = 5
/** The one-time look-back reads at most a month back (DEC-040). */
export const MAX_LOOK_BACK_DAYS = 30
const MAX_CHECK_INTERVAL_MIN = 7 * 24 * 60
const MAX_LIMIT = 1000
const MAX_STYLE = 2000
const MAX_LIST_ITEMS = 50
const MAX_ITEM_CHARS = 120
export const AUTO_CATEGORIES: readonly AutoCategory[] = ['thanks', 'faq']
export const MIX_KINDS: readonly MixKind[] = ['product_post', 'own_update', 'showcase', 'personal_post']
export const MIN_MIX_DAYS = 1
export const MAX_MIX_DAYS = 90

const invalid = (message: string): ApiError => new ApiError('invalid_input', message)

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Unknown fields are refused, not ignored; `what` opens the message, as in "Unknown limit". */
function refuseUnknownFields(given: Record<string, unknown>, known: readonly string[], what: string): void {
  for (const key of Object.keys(given)) if (!known.includes(key)) throw invalid(`${what}: ${key}.`)
}

function isCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value)
}

function textList(value: unknown, field: string, normalize: (s: string) => string = (s) => s): string[] {
  if (!Array.isArray(value)) throw invalid(`${field} must be a list.`)
  const out: string[] = []
  for (const item of value) {
    if (typeof item !== 'string') throw invalid(`${field} must contain text only.`)
    const text = normalize(item.replace(/\s+/g, ' ').trim())
    if (!text) continue
    if (text.length > MAX_ITEM_CHARS) throw invalid(`An entry in ${field} is too long (limit ${MAX_ITEM_CHARS} characters).`)
    if (!out.includes(text)) out.push(text)
  }
  if (out.length > MAX_LIST_ITEMS) throw invalid(`${field} can have at most ${MAX_LIST_ITEMS} entries.`)
  return out
}

function parseLimits(value: unknown, current: ChannelLimits): ChannelLimits {
  if (!isObject(value)) throw invalid('limits must be an object with perHour and perDay.')
  refuseUnknownFields(value, ['perHour', 'perDay'], 'Unknown limit')
  const next = { ...current }
  for (const key of ['perHour', 'perDay'] as const) {
    const n = value[key]
    if (n === undefined) continue
    if (!isCount(n) || n < 0) throw invalid('Limits must be whole numbers, zero or more.')
    if (n > MAX_LIMIT) throw invalid(`A limit cannot exceed ${MAX_LIMIT}.`)
    next[key] = n
  }
  return next
}

/** One kind of the content mix; `before` holds the entries already read, so that a kind is listed once. */
function parseMixEntry(item: unknown, before: MixSetting[]): MixSetting {
  if (!isObject(item)) throw invalid('Each entry of the content mix must be an object.')
  refuseUnknownFields(item, ['kind', 'enabled', 'everyDays'], 'Unknown field in the content mix')
  const { kind, enabled, everyDays } = item
  if (!MIX_KINDS.includes(kind as MixKind)) throw invalid(`"${String(kind)}" is not a kind of post the mix can prepare. Allowed: ${MIX_KINDS.join(', ')}.`)
  if (before.some((entry) => entry.kind === kind)) throw invalid(`The kind ${String(kind)} is listed twice.`)
  if (typeof enabled !== 'boolean') throw invalid('Each kind of the content mix must be on or off.')
  if (!isCount(everyDays) || everyDays < MIN_MIX_DAYS || everyDays > MAX_MIX_DAYS) throw invalid(`How often must be a whole number of days from ${MIN_MIX_DAYS} to ${MAX_MIX_DAYS}.`)
  return { kind: kind as MixKind, enabled, everyDays }
}

/** The content mix (DEC-033): each kind at most once, a whole number of days between 1 and 90; what is not listed is off. */
export function parseMix(value: unknown): MixSetting[] {
  if (!Array.isArray(value)) throw invalid('The content mix must be a list.')
  const out: MixSetting[] = []
  for (const item of value) out.push(parseMixEntry(item, out))
  return out
}

/** Accepts "HH:MM" on a 24-hour clock; null clears the daily summary. */
export function parseDigestTime(value: unknown): string | null {
  if (value === null) return null
  if (typeof value !== 'string') throw invalid('The summary time must be HH:MM or empty.')
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value.trim())
  if (!match) throw invalid('The summary time must look like 09:30 (24-hour clock) or be empty.')
  return `${match[1]}:${match[2]}`
}

function parseLanguages(value: unknown): string[] {
  const languages = textList(value, 'languages', (s) => s.toLowerCase())
  if (languages.length === 0) throw invalid('Choose at least one language.')
  if (languages.some((l) => !/^[a-z]{2,3}(-[a-z0-9]{2,8})*$/.test(l))) throw invalid('Languages must be language codes such as en or pt-br.')
  return languages
}

function parseStyle(value: unknown): string {
  if (typeof value !== 'string') throw invalid('The style must be text.')
  if (value.length > MAX_STYLE) throw invalid(`The style is too long (limit ${MAX_STYLE} characters).`)
  return value.trim()
}

/** The channel's own place of posts (DEC-002): a few words, or nothing (null), which means the product's, else the application's. */
function parseLocation(value: unknown): string | null {
  if (value !== null && typeof value !== 'string') throw invalid('The place of posts must be text.')
  const place = cleanLocation(value)
  if (place && place.length > MAX_LOCATION_LENGTH) throw invalid(`A place is at most ${MAX_LOCATION_LENGTH} characters.`)
  return place
}

function parseCheckInterval(value: unknown): number {
  if (!isCount(value) || value < MIN_CHECK_INTERVAL_MIN) throw invalid(`Check no more often than every ${MIN_CHECK_INTERVAL_MIN} minutes.`)
  if (value > MAX_CHECK_INTERVAL_MIN) throw invalid('Check at least once a week.')
  return value
}

function parseLookBack(value: unknown): number {
  if (!isCount(value) || value < 0 || value > MAX_LOOK_BACK_DAYS) throw invalid(`The first look goes back a whole number of days, 0 to ${MAX_LOOK_BACK_DAYS}.`)
  return value
}

function parseAutoCategories(value: unknown): AutoCategory[] {
  if (!Array.isArray(value)) throw invalid('Automatic categories must be a list.')
  const categories: AutoCategory[] = []
  for (const item of value) {
    if (!AUTO_CATEGORIES.includes(item as AutoCategory)) throw invalid(`"${String(item)}" cannot be answered automatically. Allowed: ${AUTO_CATEGORIES.join(', ')}.`)
    if (!categories.includes(item as AutoCategory)) categories.push(item as AutoCategory)
  }
  return categories
}

function parsePostingSlots(value: unknown): PostingSlot[] {
  if (!Array.isArray(value) || !value.every(isPostingSlot)) throw invalid('A posting time is a day of the week and a time of day.')
  const slots = normalizeSlots(value)
  if (slots.length > MAX_POSTING_SLOTS) throw invalid(`A channel has at most ${MAX_POSTING_SLOTS} posting times.`)
  return slots
}

function parseNotifications(value: unknown): boolean {
  if (typeof value !== 'boolean') throw invalid('Notifications must be on or off.')
  return value
}

type SettingParsers = { [K in keyof Required<ChannelSettings>]: (value: unknown, current: ChannelSettings) => ChannelSettings[K] }

/** Every setting and how a new value of it is checked. The order is the order of checking: the first wrong value is the one the person is told about. */
const PARSERS: SettingParsers = {
  languages: parseLanguages,
  style: parseStyle,
  location: parseLocation,
  topics: (value) => textList(value, 'topics'),
  queries: (value) => textList(value, 'queries'),
  checkIntervalMin: parseCheckInterval,
  lookBackDays: parseLookBack,
  limits: (value, current) => parseLimits(value, current.limits),
  autoCategories: parseAutoCategories,
  digestTime: parseDigestTime,
  postingSlots: parsePostingSlots,
  notifications: parseNotifications,
  mix: parseMix
}

const SETTING_NAMES = Object.keys(PARSERS) as (keyof ChannelSettings)[]

function applySetting<K extends keyof ChannelSettings>(next: ChannelSettings, name: K, value: unknown): void {
  next[name] = PARSERS[name](value, next)
}

/** Applies `patch` to `current` and returns the full, valid settings. Unknown fields are refused, not ignored. */
export function applySettingsPatch(current: ChannelSettings, patch: unknown): ChannelSettings {
  if (!isObject(patch)) throw invalid('Settings must be an object.')
  refuseUnknownFields(patch, SETTING_NAMES, 'Unknown setting')

  const next: ChannelSettings = { ...current, limits: { ...current.limits } }
  for (const name of SETTING_NAMES) {
    if (patch[name] !== undefined) applySetting(next, name, patch[name])
  }
  return next
}
