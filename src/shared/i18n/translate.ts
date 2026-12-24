import type { UiLanguage } from '../language'
import { RU_EXACT } from './ru'
import { RU_PATTERNS, type PatternRule } from './patterns'
import { RU_ACCOUNT_CHECK_PATTERNS } from './ru/account-check'
import { RU_ACCOUNT_TURNS_PATTERNS } from './ru/account-turns'
import { RU_AUDIENCE_PATTERNS } from './ru/audience'
import { RU_STUDIO_PATTERNS } from './ru/studio'
import { RU_CLOUD_PATTERNS } from './ru/cloud'
import { RU_LOCATION_PATTERNS } from './ru/location'
import { RU_RESEARCH_PATTERNS } from './ru/research'
import { RU_OUTREACH_PATTERNS } from './ru/outreach'
import { RU_REEL_PATTERNS } from './ru/reel'
import { RU_REEL_CORE_PATTERNS } from './ru/reel-core'

/**
 * The rules of the audience readings, of the Studio and of the account check begin (or end) with their own words, so they are tried first. The rules of
 * who goes first on an account come before the account check's: its "Not sent: …" rule would take their line and leave it in English.
 */
const PATTERNS: readonly PatternRule[] = [...RU_REEL_PATTERNS, ...RU_REEL_CORE_PATTERNS, ...RU_ACCOUNT_TURNS_PATTERNS, ...RU_AUDIENCE_PATTERNS, ...RU_STUDIO_PATTERNS, ...RU_ACCOUNT_CHECK_PATTERNS, ...RU_CLOUD_PATTERNS, ...RU_LOCATION_PATTERNS, ...RU_OUTREACH_PATTERNS, ...RU_RESEARCH_PATTERNS, ...RU_PATTERNS]

const MAX_CACHE_SIZE = 4096
const ruCache = new Map<string, string>()

/** Clears the memoized translation cache (used in tests). */
export function clearTranslationCache(): void {
  ruCache.clear()
}

/**
 * The lines about a run of the AI hold its title inside them: the pill of the top bar ("AI working: <title> · 0:23", "AI: <title> finished") and a
 * run that corrects an earlier answer ("Correcting: <title in small letters>"). The title is found the way a title alone is (the dictionary, then
 * the rules), so a run's name reads the same in the pill and in the panel; a title with no Russian stays as it is inside the Russian line.
 */
const RUN_ENDED: Record<string, string> = { finished: 'готово', failed: 'ошибка', stopped: 'остановлено' }
const lowerFirst = (text: string): string => text.charAt(0).toLowerCase() + text.slice(1)
const upperFirst = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1)
const runTitle = (title: string): string => lookupCore(title) ?? title

function lookupRunLine(line: string): string | null {
  if (!line.startsWith('AI') && !line.startsWith('Correcting: ')) return null
  const working = /^AI working: (.+) · (\d+:\d\d(?: \(\+\d+\))?)$/.exec(line)
  if (working) return `ИИ работает: ${runTitle(working[1])} · ${working[2]}`
  const ended = /^AI: (.+) (finished|failed|stopped)$/.exec(line)
  if (ended) return `ИИ: ${runTitle(ended[1])} — ${RUN_ENDED[ended[2]]}`
  const correcting = /^Correcting: (.+)$/.exec(line)
  if (correcting) {
    const title = lookupCore(upperFirst(correcting[1]))
    return `Исправление ответа: ${title === null ? correcting[1] : lowerFirst(title)}`
  }
  return null
}

function lookupCore(core: string): string | null {
  const direct = RU_EXACT[core]
  if (direct !== undefined) return direct

  const normalized = core.includes('\n') || core.includes('  ') || core.includes('\t') ? core.replace(/\s+/g, ' ') : core
  if (normalized !== core) {
    const byNorm = RU_EXACT[normalized]
    if (byNorm !== undefined) return byNorm
  }

  const run = lookupRunLine(normalized)
  if (run !== null) return run

  for (const [regex, replace] of PATTERNS) {
    if (regex.test(normalized)) {
      return normalized.replace(regex, (...args) => replace(...(args as string[])))
    }
  }

  // Trailing punctuation variants when the base phrase is in the dictionary (e.g. "Status:", "Loading…").
  if (normalized.length > 2) {
    const last = normalized[normalized.length - 1]
    if (last === ':' || last === '…') {
      const base = normalized.slice(0, -1)
      const hit = RU_EXACT[base]
      if (hit !== undefined) return `${hit}${last}`
    }
    if (normalized.endsWith('...')) {
      const base = normalized.slice(0, -3)
      const hit = RU_EXACT[base]
      if (hit !== undefined) return `${hit}…`
    }
    if (normalized.startsWith('(') && normalized.endsWith(')') && normalized.length > 3) {
      const inner = normalized.slice(1, -1)
      const innerHit = lookupCore(inner)
      if (innerHit !== null) return `(${innerHit})`
    }
  }

  return null
}

function translateCore(core: string): string {
  const direct = lookupCore(core)
  if (direct !== null) return direct

  // Leading middle-dot separator (e.g. "· read Nov 30, 2026" or "· looked at …").
  if (core.startsWith('· ') && core.length > 2) {
    const rest = core.slice(2)
    const restTranslated = translateCore(rest)
    if (restTranslated !== rest) return `· ${restTranslated}`
  }

  // Safe composite metadata lines joined with middle dots (e.g. "Account · Ready · 3 drafts").
  // Bounded by length and single-line so long user paragraphs are never split.
  if (core.length <= 260 && !core.includes('\n') && core.includes(' · ')) {
    const parts = core.split(' · ')
    let changed = false
    const mapped = parts.map((part) => {
      const hit = lookupCore(part.trim())
      if (hit !== null && hit !== part.trim()) {
        changed = true
        return hit
      }
      return part
    })
    if (changed) return mapped.join(' · ')
  }

  return core
}

/**
 * Translates a UI string from English into the chosen interface language.
 * Returns `raw` untouched when `lang === 'en'` or when the string is not a recognized UI phrase
 * (protecting user content such as product names, post bodies, handles and URLs).
 */
export function translateText(raw: string, lang: UiLanguage): string {
  if (lang === 'en' || !raw) return raw

  const cached = ruCache.get(raw)
  if (cached !== undefined) return cached

  const leadMatch = /^\s*/.exec(raw)
  const lead = leadMatch ? leadMatch[0] : ''
  if (lead.length === raw.length) return raw

  const trailMatch = /\s*$/.exec(raw)
  const trail = trailMatch ? trailMatch[0] : ''
  const core = raw.slice(lead.length, raw.length - trail.length)

  const translatedCore = translateCore(core)
  const result = translatedCore === core ? raw : `${lead}${translatedCore}${trail}`

  if (ruCache.size >= MAX_CACHE_SIZE) ruCache.clear()
  ruCache.set(raw, result)
  return result
}

/** Convenience helper for inline English/Russian branching in TypeScript modules. */
export function pickLang<T>(lang: UiLanguage, en: T, ru: T): T {
  return lang === 'ru' ? ru : en
}
