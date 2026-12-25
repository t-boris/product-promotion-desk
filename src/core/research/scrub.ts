// What may be kept or shown of a stranger's words in research (DEC-066, REQ-019, REQ-021): plain bounded text without the names of children,
// without contacts and without exact dates. One set of rules for stored records, for what the generic reader keeps of a research thread, and for
// every diagnostic line (logs, AI progress, errors). Pure: no database, no clock.
//
// How the rules decide:
//  - A child's name is removed only on positive evidence: a capitalised word, in text whose capitals mean something, that stands beside a word
//    for a child, an age or a naming word ("my son Liam", "Liam (5)", "Liam is my son", "we named her Emma"), or a name the reader of the
//    source flagged. An ordinary lower-case word after "kids", "baby" or "year" is never a name.
//  - A run of digits is a telephone number by its shape (three groups, a country code) or by a word beside it ("call", "number"). A range or a
//    price is not one.
//  - A platform word is a contact only with a handle beside it and a sign that a contact is being given ("my insta is …", "IG: …").
//  - A date with a day is removed wherever it stands; the month and the year stay. A bare day ("the 14th", "3/14") is removed where the text
//    says it is a birthday.
//  - What the rules cannot decide they do not guess: `unresolvedCue` tells the caller that a value still announces personal data nothing could
//    be removed from, and the caller blanks or refuses that value.
// Running the rules twice gives the same text.

import { EVIDENCE_LIMITS } from '../../shared/research'
import { plainText } from '../assist/kit'
import { HANDLE_KIND, MINE, PLATFORM, REACH, withoutAccounts, withoutPhones } from './scrub-contacts'
import { withoutDates } from './scrub-dates'
import { AFTER, BEFORE, L } from './scrub-marks'
import { capitalsMean, childNames, namesIn, withoutNames } from './scrub-names'
import { withoutStreets } from './scrub-streets'

export { CONTACT, DATE, LINK, NAME, PLACE } from './scrub-marks'
export { childNames }

export interface ScrubOptions {
  /** Names the reader of the source noticed. They are removed besides the ones the text gives away itself. */
  names?: readonly string[]
  /** Addresses that are the record's own source link: they stay readable in a diagnostic line. */
  keepLinks?: readonly string[]
}

/** The same text without contacts, exact dates, street addresses and children's names. It keeps its length bound to the caller. */
export function withoutPersonalData(text: string, options: ScrubOptions = {}): string {
  // A kept source link is set aside while the rules run: its digits are not a telephone number and it is not a contact.
  const kept = [...new Set(options.keepLinks ?? [])].filter((link) => link !== '')
  let out = text
  kept.forEach((link, index) => { out = out.split(link).join(`\uE000${String.fromCharCode(0xe100 + index)}\uE001`) })
  out = withoutPhones(withoutDates(withoutStreets(withoutAccounts(out))))
  out = withoutNames(out, [...(options.names ?? []), ...childNames(text)])
  kept.forEach((link, index) => { out = out.split(`\uE000${String.fromCharCode(0xe100 + index)}\uE001`).join(link) })
  return out
}

/** One plain line of a stranger's words, bounded and without personal data: the only form in which research keeps or shows them. */
export function scrubText(raw: unknown, max: number, options: ScrubOptions = {}): string {
  if (typeof raw !== 'string') return ''
  // Personal data is removed before the cut, so half of a contact never survives at the end of the line.
  return plainText(withoutPersonalData(plainText(raw, 20_000), options), max)
}

/**
 * One plain bounded line of what the owner wrote as their own plan: a decision, a next test, a correction of a conclusion, an assumption. It is
 * kept as typed (the telephone of a venue, the date of a test and a community's name are the plan), except the name of a child that the words
 * themselves identify ("my son Toby") or that a reader flagged.
 */
export function scrubOwnText(raw: unknown, max: number, options: Pick<ScrubOptions, 'names'> = {}): string {
  if (typeof raw !== 'string') return ''
  return plainText(withoutChildNames(plainText(raw, 20_000), options.names), max)
}

/** The same text without the names of children it identifies itself, and without the given ones. Nothing else is touched, not even its line breaks. */
export function withoutChildNames(text: string, names: readonly string[] = []): string {
  return withoutNames(text, [...names, ...childNames(text)])
}

const REMOVED = '\\[(?:contact|link|address)\\]'
const CONTACT_CUES = [
  new RegExp(`${BEFORE}${MINE}\\s+${PLATFORM}${AFTER}(?!\\s+(?:post|posts|feed|page|ads?|stories|story|reels?|group|groups)${AFTER})(?![^.!?\\n]{0,40}${REMOVED})`, 'iu'),
  new RegExp(`${BEFORE}${REACH}\\s+(?:me|us)\\s+(?:on|via|at|through|en|por)\\s+${PLATFORM}${AFTER}(?![^.!?\\n]{0,40}${REMOVED})`, 'iu'),
  new RegExp(`${BEFORE}(?:snap|insta|kik|venmo)\\s+(?:me|us)${AFTER}(?![^.!?\\n]{0,40}${REMOVED})`, 'iu'),
  new RegExp(`${BEFORE}${MINE}\\s+(?:number|phone|cell|mobile|e-?mail|address|${HANDLE_KIND}|n[uú]mero|tel[eé]fono|correo|direcci[oó]n|номер|телефон|адрес|почта)\\s*(?:is\\s+|es\\s+|[:=—-]\\s*)(?!\\s*${REMOVED})(?=\\S)`, 'iu'),
  new RegExp(`${BEFORE}(?:(?:we|i)\\s+live\\s+(?:at|on)|vivimos\\s+en|vivo\\s+en|жив[её]м\\s+на|живу\\s+на)\\s+(?=\\d|(?:calle|avenida|ул|улиц)${AFTER})`, 'iu'),
  new RegExp(`${BEFORE}[\\p{L}\\p{N}_.-]+\\s+(?:at|arroba)\\s+[\\p{L}\\p{N}-]+\\s+(?:dot|punto)\\s+${L}{2,}`, 'iu'),
  new RegExp(`(?<![\\p{L}\\p{N}@./-])(?:linktr\\.ee|instagram\\.com|facebook\\.com|fb\\.com|t\\.me|wa\\.me|tiktok\\.com|snapchat\\.com|discord\\.gg|vk\\.com)${AFTER}`, 'iu')
]
/** "insta: …" with nothing removed after it. Only in a stranger's own words: a reader's sentence may say "Instagram: used for ads". */
const LABEL_CUE = new RegExp(`(?<=^\\s*|[,;.(]\\s*|${BEFORE}(?:or|and|y|o|и|или)\\s+)${PLATFORM}\\s*[:=](?!\\s*${REMOVED})`, 'iu')
const BIRTH_CUE = new RegExp(
  `${BEFORE}(?:born(?:\\s+on)?|(?:birth\\s?day|b-?day|cumplea[ñn]os|cumple)\\s+(?:is|was|falls|es|fue)(?:\\s+on|\\s+el)?|d\\.?o\\.?b\\.?|date\\s+of\\s+birth|naci[oó](?:\\s+el)?|родил(?:ся|ась)|день\\s+рождения\\s*[-—:]?)` +
  `\\s*:?\\s+(?:(?:the|el|on|in)\\s+)?(?<![$€£₽#])\\d{1,2}(?!\\d|\\s*(?:years?|yrs?|yo|months?|weeks?|wks?|days?|hours?|lbs?|pounds?|oz|kg|am|pm|kids|children|guests|people|a[ñn]os|meses|semanas|лет|года?|месяц|недел)|[:%])`, 'iu')

/** Which stored part of a record a value is: a stranger's own words (`quote`, `title`) or what a reader wrote about them. */
export type KeptPart = 'quote' | 'title' | 'field'

/**
 * True when a value that has been through `scrubText` still announces personal data from which nothing could be removed with confidence: a
 * contact being given without a recognisable handle, a birthday with a day in a form the rules do not know, or, in a stranger's own words whose
 * capitals mean nothing, a word where a child's name stands. The caller blanks or refuses such a value instead of storing it.
 */
export function unresolvedCue(scrubbed: string, part: KeptPart): boolean {
  if (scrubbed === '') return false
  if (CONTACT_CUES.some((cue) => cue.test(scrubbed)) || BIRTH_CUE.test(scrubbed)) return true
  if (part === 'field') return false
  if (LABEL_CUE.test(scrubbed)) return true
  // What was removed is not a word of the sentence.
  const lines = scrubbed.replace(/\[(?:name|contact|link|address|date)\]/g, '§').split('\n')
  return lines.some((line) => {
    if (!capitalsMean(line)) return namesIn(line, false).length > 0
    // Capitals mean something here, and a lower-case word still stands where a child's name stands after "my son": no list knows it and it is not
    // an ordinary word of such a sentence ("my son zayden had fun"). Nothing can be removed with confidence, so the value is reported.
    const doubtful: string[] = []
    namesIn(line, true, doubtful)
    return doubtful.length > 0
  })
}

/** Keep only a marker in the generic reader. The research story already carries its one bounded quote. */
export function researchExcerpt(text: string): string {
  return text.trim() ? '[source text omitted]' : ''
}

/** A log line, a progress line or an error message of research work. */
export function scrubDiagnostic(text: unknown, options: ScrubOptions = {}): string {
  return scrubText(typeof text === 'string' ? text : String(text), EVIDENCE_LIMITS.diagnostic, options)
}

/** AI tasks that work on strangers' stories for a study carry this prefix; their progress lines and failures are scrubbed where every run is tracked. */
export const RESEARCH_TASK_PREFIX = 'research.'
export const isResearchTask = (label: string): boolean => label.startsWith(RESEARCH_TASK_PREFIX)
