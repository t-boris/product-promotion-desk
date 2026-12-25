// Saved conclusions by today's privacy rules: what is masked when one is shown, and what is removed from the stored row itself.

import { EVIDENCE_FIELDS, type ResearchPrivacyRedaction } from '../../shared/research'
import type { Id, IsoTime } from '../../shared/types'
import { isRecord } from '../assist/kit'
import { privateCitation } from './evidence-addresses'
import { canonicalAddress, publicAddress } from './intake'
import { childNames, withoutChildNames, withoutPersonalData } from './scrub'

const HISTORY_TEXT = new Set(['text', 'title', 'channel', 'region', 'summary', 'relevance', 'quote', 'theme', 'statement', 'source', 'contradictions', 'recommendations', ...EVIDENCE_FIELDS])

/** The names of children that the texts of a saved conclusion give away themselves, wherever in it they stand. */
function historyNames(value: unknown, key = ''): string[] {
  if (Array.isArray(value)) return value.flatMap((entry) => historyNames(entry, key))
  if (isRecord(value)) return Object.entries(value).flatMap(([k, v]) => historyNames(v, k))
  return typeof value === 'string' && HISTORY_TEXT.has(key) ? childNames(value) : []
}

/** One text of a saved conclusion by today's rules. An assumption is the owner's own line: only the name of a child leaves it. */
const historyText = (value: string, key: string, names: readonly string[]): string =>
  key === 'statement' ? withoutChildNames(value, names) : withoutPersonalData(value, { names })

/** A copy of a saved value with every text in it passed through `rewrite`, which is told the field the text stands in. */
function rewriteTexts(value: unknown, key: string, rewrite: (text: string, key: string) => string): unknown {
  if (Array.isArray(value)) return value.map((entry) => rewriteTexts(entry, key, rewrite))
  if (isRecord(value)) return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, rewriteTexts(v, k, rewrite)]))
  return typeof value === 'string' ? rewrite(value, key) : value
}

/**
 * A saved conclusion as it may be shown today (REQ-019 criterion 6). The stored row is never rewritten for this: a name or a contact that
 * today's rules recognise in it is masked on the way out, in every text, and `fields` says where. A name a reader flags later is removed from
 * the stored row itself by the marked privacy-only redaction (`EvidencePrivacy.redactHistory`).
 */
export function maskHistory<T>(snapshot: T, given: readonly string[] = []): { shown: T; fields: string[] } {
  const names = [...new Set([...given, ...historyNames(snapshot)])]
  const fields = new Set<string>()
  const shown = rewriteTexts(snapshot, '', (text, key) => {
    if (!HISTORY_TEXT.has(key) || (key === 'source' && canonicalAddress(text))) return text
    const clean = historyText(text, key, names)
    if (clean !== text) fields.add(key)
    return clean
  })
  return { shown: shown as T, fields: [...fields].sort() }
}

/** The mark of a saved conclusion from which personal details were removed, in the stored row or on the way out. */
export function redactionMark(createdAt: IsoTime, redactedAt: string | null, stored: string, shown: readonly string[]): { privacyRedaction?: ResearchPrivacyRedaction } {
  const fields = [...new Set([...(JSON.parse(stored) as string[]), ...shown])].sort()
  return redactedAt || shown.length ? { privacyRedaction: { reason: 'privacy', redactedAt: redactedAt ?? createdAt, fields } } : {}
}

/** A conclusion as it is stored: the sources, the analysis and the list of redacted fields are JSON. */
export interface StoredConclusion { id: Id; text: string; evidence: string; analysis: string | null; fields: string }

/** What has to leave a stored conclusion: the names, and the address that turned out to be private. */
export interface Sensitive { names: readonly string[]; address?: string }

/** An address inside a stored conclusion: a private one is replaced by its digest where it is an identity and removed everywhere else. */
function redactedAddress(value: string, key: string, sensitive: Sensitive): string {
  const canonical = canonicalAddress(value)
  if (!canonical || (canonical !== sensitive.address && publicAddress(value, sensitive.names))) return value
  return key === 'id' ? privateCitation(canonical) : ''
}

/** The stored conclusion without the personal details, or null when it holds none of them. */
export function redactConclusion(row: StoredConclusion, sensitive: Sensitive): StoredConclusion | null {
  const saved = { text: row.text, evidence: JSON.parse(row.evidence) as unknown, analysis: row.analysis === null ? null : JSON.parse(row.analysis) as unknown }
  // A name one text of the conclusion gives away is removed from all of them.
  const names = [...new Set([...sensitive.names, ...historyNames(saved)])]
  const redacted = new Set<string>()
  const redact = (value: unknown, field: string): unknown => rewriteTexts(value, field, (text, key) => {
    const isAddress = key === 'id' || key === 'url' || (key === 'source' && canonicalAddress(text))
    const clean = isAddress ? redactedAddress(text, key, sensitive) : HISTORY_TEXT.has(key) ? historyText(text, key, names) : text
    if (clean !== text) redacted.add(key)
    return clean
  })
  const next = {
    id: row.id, text: redact(saved.text, 'text') as string, evidence: JSON.stringify(redact(saved.evidence, 'evidence')),
    analysis: row.analysis === null ? null : JSON.stringify(redact(saved.analysis, 'analysis'))
  }
  if (!redacted.size) return null
  return { ...next, fields: JSON.stringify([...new Set([...(JSON.parse(row.fields) as string[]), ...redacted])].sort()) }
}
