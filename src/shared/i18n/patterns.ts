/**
 * Dynamic English -> Russian pattern rules for interpolated UI strings, plural forms,
 * relative times, shared platform notes/limits, and common diagnostic/validation messages.
 *
 * Rules are evaluated in order; more specific patterns come before general prefixes.
 */

import { RU_CHANNEL_PATTERNS, RU_PEOPLE_PATTERNS } from './patterns-channels'
import { RU_GENERAL_PATTERNS, RU_INLINE_PATTERNS, RU_SETTINGS_PATTERNS, RU_STATUS_PATTERNS } from './patterns-general'
import { RU_CAROUSEL_PATTERNS, RU_MEDIA_PATTERNS, RU_PUBLISHING_PATTERNS } from './patterns-posts'
import { RU_PRODUCT_PATTERNS } from './patterns-products'
import type { PatternRule } from './patterns-words'

export type { PatternRule } from './patterns-words'

/** The first rule that fits a text translates it, so the order of these lists matters as much as the order inside them. */
export const RU_PATTERNS: readonly PatternRule[] = [
  // Kept first: each begins with its own words, and the looser rules of the other lists would translate only a part of these lines.
  ...RU_CAROUSEL_PATTERNS,
  ...RU_PEOPLE_PATTERNS,
  ...RU_GENERAL_PATTERNS,
  ...RU_STATUS_PATTERNS,
  ...RU_PUBLISHING_PATTERNS,
  ...RU_MEDIA_PATTERNS,
  ...RU_CHANNEL_PATTERNS,
  ...RU_PRODUCT_PATTERNS,
  ...RU_SETTINGS_PATTERNS,
  ...RU_INLINE_PATTERNS
]
