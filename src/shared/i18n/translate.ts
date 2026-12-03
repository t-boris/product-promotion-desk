import type { UiLanguage } from '../language'
import { RU_EXACT } from './ru'
import { RU_PATTERNS, type PatternRule } from './patterns'
import { RU_AUDIENCE_PATTERNS } from './ru/audience'

/** The rules of the audience readings begin with their own words, so they are tried first. */
const PATTERNS: readonly PatternRule[] = [...RU_AUDIENCE_PATTERNS, ...RU_PATTERNS]

const MAX_CACHE_SIZE = 4096
const ruCache = new Map<string, string>()

/** Clears the memoized translation cache (used in tests). */
export function clearTranslationCache(): void {
  ruCache.clear()
}

function lookupCore(core: string): string | null {
  const direct = RU_EXACT[core]
  if (direct !== undefined) return direct

  const normalized = core.includes('\n') || core.includes('  ') || core.includes('\t') ? core.replace(/\s+/g, ' ') : core
  if (normalized !== core) {
    const byNorm = RU_EXACT[normalized]
    if (byNorm !== undefined) return byNorm
  }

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
