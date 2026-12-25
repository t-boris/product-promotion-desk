// What several kinds of AI help (ai-help.ts) hold in common: the limits of an idea, and the honesty checks on a voice or a profile the AI proposes.

import type { Claim } from '../assist/kit'

/** The longest reason given for an idea, and how long the engine has to think of ideas. */
export const MAX_REASON = 200
export const SUGGEST_TIMEOUT_MS = 120_000

// Wording that presents a login as an independent third party, which a role must never do.
export const NEUTRAL_THIRD_PARTY =
  /\b(?:independent|neutral|unbiased|impartial|third[- ]party)\b|\b(?:happy|satisfied|loyal|ordinary|regular|normal)\s+(?:customer|user|client)s?\b|\bjust\s+(?:an?\s+)?(?:\w+\s+)?(?:user|customer)\b/i
// Credentials and experience a role may claim only when an approved statement says the same.
const CREDENTIAL_CLAIM = /\b(?:certified|licensed|accredited|qualified|professional|expert|doctor|ph\.?d|degrees?|\d+\+?\s+years?)\b/gi

/** Whether the text claims a credential or experience that no approved statement mentions. */
export function unsupportedCredential(text: string, claims: Claim[]): boolean {
  const claimed = text.match(CREDENTIAL_CLAIM) ?? []
  if (claimed.length === 0) return false
  const evidence = claims.map((c) => c.text.toLowerCase()).join('\n')
  return claimed.some((c) => !evidence.includes(c.toLowerCase()))
}
