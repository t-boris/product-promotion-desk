// Taking single companies out of a text that outlives them or leaves the application: the export and what a cleaned campaign keeps (REQ-024, REQ-037).
import type { Company } from '../../shared/outreach'
import { holdsCredential } from '../assist/kit'

export const EMAIL = /[^\s<>()"',;:@]+@[^\s<>()"',;:@]+\.[a-z]{2,}/gi
const LINK = /\b(?:https?:\/\/|www\.|file:\/\/)[^\s<>()[\]]+|\b(?:localhost|127\.0\.0\.1)(?::\d+)?(?:\/[^\s<>()[\]]*)?/gi
/** Ids of messages and threads as Gmail writes them: a long number, or sixteen signs of a hex number. */
const MAIL_ID = /\b(?:\d{15,20}|(?=[0-9a-f]*\d)[0-9a-f]{16})\b/gi

export interface Names {
  companies: Pick<Company, 'name' | 'domain' | 'otherDomains' | 'contacts' | 'client' | 'project'>[]
  /** Other people: the founder, who wrote. */
  people: string[]
  /** End clients and their projects from the trials and the orders. */
  clients: string[]
  /** Postal addresses. */
  addresses?: string[]
}

const whole = (words: string, flags: string): RegExp => new RegExp(`(?<![\\p{L}\\p{N}])${words.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+')}(?![\\p{L}\\p{N}])`, flags)
const longestFirst = <T extends readonly [string, string]>(list: T[]): T[] => list.sort((a, b) => b[0].length - a[0].length)

/** Companies become numbers; people, their addresses, links, ids of mail and end clients become a word for what stood there. */
export function withoutNames({ companies, people, clients, addresses = [] }: Names): (raw: string) => string {
  const long = (list: (string | undefined)[], least: number): string[] => [...new Set(list.map((t) => (t ?? '').trim()).filter((t) => t.length >= least))]
  const swaps = longestFirst([
    ...long(addresses, 3).map((t) => [t, '[address]'] as const),
    // The name inside the domain is how a company is often called: "acme" for acme.com.
    ...companies.flatMap((c, i) => long([c.name, c.domain, ...c.otherDomains, ...(c.domain ? [c.domain.split('.')[0]] : [])], 3).map((t) => [t, `Company ${i + 1}`] as const)),
    ...long([...companies.flatMap((c) => [c.client, c.project]), ...clients], 3).map((t) => [t, '[client]'] as const),
    ...long([...companies.flatMap((c) => c.contacts.map((p) => p.name)), ...people], 3).map((t) => [t, '[person]'] as const)
  ]).map(([t, label]) => [whole(t, 'giu'), label] as const)
  // A single first or last name is looked for as it is written, so the word "will" stays a word. A shared address has a name of a team, not of a person.
  const parts = long([...companies.flatMap((c) => c.contacts.filter((p) => p.kind !== 'shared').map((p) => p.name)), ...people].flatMap((name) => name.split(/\s+/)).map((p) => p.replace(/[^\p{L}'’-]/gu, '')).filter((p) => /^\p{Lu}/u.test(p)), 3).map((t) => whole(t, 'gu'))
  return (raw) => {
    if (holdsCredential(raw)) return '[removed]'
    let text = raw.replace(LINK, '[link]').replace(EMAIL, '[address]').replace(MAIL_ID, '[id]')
    for (const [found, label] of swaps) text = text.replace(found, label)
    for (const found of parts) text = text.replace(found, '[person]')
    return text.replace(/\s+/g, ' ').trim()
  }
}

/** The words of a link; one with a stray percent sign is read as it stands. */
function decoded(link: string): string {
  try {
    return decodeURIComponent(link)
  } catch {
    return link
  }
}

/** Whether a link itself names a company, a person or an end client: "/profile/acme-studio" tells who it is as the name does. */
export function linkNames(url: string, clean: (raw: string) => string): boolean {
  const words = decoded(url.replace(/^https?:\/\//i, ''))
  return [words, words.replace(/[^\p{L}\p{N}@.]+/gu, ' ')].some((w) => /\[(?:person|client|address|removed)\]|\bCompany \d+\b/.test(clean(w)))
}
