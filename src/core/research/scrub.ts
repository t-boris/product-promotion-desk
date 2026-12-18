// What may be kept or shown of a stranger's words in research (DEC-066, REQ-019, REQ-021): plain bounded text without the names of children,
// without contacts and without exact dates. One set of rules for stored records, for what the generic reader keeps of a research thread, and for
// every diagnostic line (logs, AI progress, errors). Pure: no database, no clock.
//
// The rules err on the side of removing. A date with a day is removed wherever it stands, because nothing in a sentence says reliably whether it
// is a birthday; the month and the year stay. Running the rules twice gives the same text.

import { EVIDENCE_LIMITS } from '../../shared/research'
import { plainText } from '../assist/kit'

export const NAME = '[name]'
export const CONTACT = '[contact]'
export const LINK = '[link]'
export const DATE = '[date]'
export const PLACE = '[address]'

const L = '\\p{L}'
const WORD = `[${L}\\p{N}_]`
const BEFORE = `(?<!${WORD})`
const AFTER = `(?!${WORD})`
/** A given name as it is written: a capital letter and at least one small one, with an optional hyphenated second part. */
const GIVEN = `\\p{Lu}\\p{Ll}+(?:-\\p{Lu}\\p{Ll}+)?`

const EN_KIN =
  '(?:grand)?(?:sons?|daughters?)|step(?:son|daughter)|kids?|kiddos?|child(?:ren)?|bab(?:y|ies)|boys?|girls?|toddlers?|twins?|triplets?|newborn|infant|little\\s+one|niece|nephew|' +
  '\\d{1,2}\\s?-?\\s?(?:yo|y\\/o|yr\\.?\\s?old|years?[- ]old|months?[- ]old)'
const RU_KIN =
  'сын(?:а|у|ом|е|ок|очек|очка|ишка|ишку)?|доч(?:ь|ка|ери|ерью|ке|ку|кой|урка|урку|енька|еньку)|реб[её]н(?:ок|ка|ку|ком|ке)|малыш(?:а|у|ом|ка|ку|ке)?|' +
  'внук(?:а|у)?|внучк[аеуи]|мальчик(?:а|у)?|девочк[аеуи]|племянни(?:к|ка|ку|ца|цу|це)|двойняш(?:ки|ек)|близнец(?:ы|ов)'
const KIN = `(?:${EN_KIN}|${RU_KIN})`
const MONTH_EN = '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)'
const MONTH_RU = '(?:январ[яь]|феврал[яь]|март[а]?|апрел[яь]|ма[яй]|июн[яь]|июл[яь]|август[а]?|сентябр[яь]|октябр[яь]|ноябр[яь]|декабр[яь])'
const STREET_EN = '(?:Street|St|Avenue|Ave|Road|Rd|Boulevard|Blvd|Drive|Dr|Lane|Ln|Court|Ct|Way|Place|Pl|Terrace|Ter|Circle|Cir|Highway|Hwy|Parkway|Pkwy)'

/** Capitalised words that follow a word for a child without being its name. */
const NOT_A_NAME = new Set([
  'I', 'And', 'But', 'The', 'He', 'She', 'We', 'They', 'It', 'So', 'Then', 'When', 'Who', 'Is', 'Was', 'Has', 'Had', 'Will', 'Did', 'Does', 'In', 'On', 'At', 'For', 'To', 'My', 'Our',
  'Mom', 'Mum', 'Dad', 'Mommy', 'Daddy', 'Grandma', 'Grandpa', 'Santa',
  'Он', 'Она', 'Мы', 'Они', 'Это', 'И', 'Но', 'А', 'В', 'На', 'Я', 'Так', 'Тогда', 'Когда', 'Не'
])

/** Where a child's name stands beside the word that says it is a child. The name is the first group. */
const NAME_FINDERS = [
  // "my son Liam", "our 5yo, Mia", "daughter named Emma", "сына зовут Миша", "дочка Аня"
  new RegExp(`${BEFORE}${KIN}${AFTER}[,:]?\\s+(?:(?:is\\s+|was\\s+)?(?:named|called)\\s+|зовут\\s+|по\\s+имени\\s+)?(${GIVEN})${AFTER}`, 'giu'),
  // "the kids, who are called Noah …": the naming word within the same sentence as the child
  new RegExp(`${BEFORE}${KIN}${AFTER}[^.!?\\n]{0,40}?${BEFORE}(?:named|called|name\\s+is|name['’]s|зовут|по\\s+имени)\\s+(${GIVEN})${AFTER}`, 'giu'),
  // "Liam, our son"
  new RegExp(`${BEFORE}(${GIVEN}),?\\s+(?:my|our|his|her|their|мо[йяю]|наш[аеу]?)\\s+(?:${WORD}+\\s+)?${KIN}${AFTER}`, 'giu'),
  // "Emma's 5th birthday", "Liam's party"
  new RegExp(`${BEFORE}(${GIVEN})['’]s\\s+(?:\\w+\\s+)?(?:birthday|bday|b-day|party|christening|baptism|quince(?:a[nñ]era)?)${AFTER}`, 'giu'),
  // "Liam turned 5", "Миша исполнилось 5"
  new RegExp(`${BEFORE}(${GIVEN})\\s+(?:just\\s+|is\\s+|was\\s+)?(?:turn(?:ed|s|ing)|исполни(?:лось|тся)|исполняется)\\s+\\d`, 'giu')
]

const escape = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** The names of children that a text gives away by the words around them. */
export function childNames(text: string): string[] {
  const names = new Set<string>()
  for (const finder of NAME_FINDERS) {
    for (const match of text.matchAll(finder)) {
      const name = match[1]
      // The patterns ignore case for the words around the name; the name itself must start with a capital letter.
      if (name && /^\p{Lu}\p{Ll}/u.test(name) && !NOT_A_NAME.has(name)) names.add(name)
    }
  }
  return [...names]
}

function withoutNames(text: string, names: readonly string[]): string {
  let out = text
  for (const raw of names) {
    const name = raw.trim()
    if (name.length < 2) continue
    const capital = name[0]!.toLocaleUpperCase() + name.slice(1)
    // A name is removed wherever it is written as a name (capitalised or in capitals), so "Will" goes and "will" stays.
    for (const form of new Set([capital, name.toLocaleUpperCase()])) out = out.replace(new RegExp(`${BEFORE}${escape(form)}${AFTER}`, 'gu'), NAME)
  }
  return out
}

const ADDRESS = /\b(?:[a-z][a-z0-9+.-]*:\/\/|www\.)[^\s<>"')\]]+/gi
const EMAIL = /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+/gu
const HANDLE = new RegExp(`(?<![${L}\\p{N}_/@.])(?:@[${L}\\p{N}_.]{2,30}|\\/?u\\/[${L}\\p{N}_-]{2,30})`, 'gu')
const NUMERIC_DATE = /(?<![\d./-])(?:\d{4}-\d{1,2}-\d{1,2}|\d{1,2}[./-]\d{1,2}[./-](?:\d{4}|\d{2}))(?![\d/-]|\.\d)/g
const WORDED_DATE = new RegExp(
  `${BEFORE}(?:${MONTH_EN}\\.?\\s+\\d{1,2}(?!\\d)(?:st|nd|rd|th)?(?:,?\\s+\\d{4}(?!\\d))?|\\d{1,2}(?:st|nd|rd|th)?\\s+(?:of\\s+)?${MONTH_EN}${AFTER}\\.?(?:,?\\s+\\d{4}(?!\\d))?|\\d{1,2}(?:-?го)?\\s+${MONTH_RU}${AFTER}(?:\\s+\\d{4}(?!\\d))?(?:\\s*(?:г\\.|года))?)`,
  'giu'
)
const PHONE = /(?<![\p{L}\p{N}$€£₽#])\+?\(?\d[\d\s().-]{5,}\d(?![\p{L}\p{N}%])/gu
// Case-sensitive: a house number, capitalised words and a capitalised kind of street. "5 kids went all the way" is not an address.
const STREET = new RegExp(
  `${BEFORE}\\d{1,6}\\s+(?:(?:\\p{Lu}[${L}\\p{N}'’.-]*|\\d+(?:st|nd|rd|th))\\s+){1,4}${STREET_EN}${AFTER}\\.?(?:,?\\s*(?:[Aa]pt|[Aa]partment|[Ss]uite|[Ss]te|[Uu]nit|#)\\.?\\s*[${L}\\p{N}-]+)?`,
  'gu'
)
const STREET_RU = new RegExp(
  `${BEFORE}(?:ул\\.|улиц[аеыу]|проспект[ае]?|пр-т|пр\\.|пер\\.|переул(?:ок|ке)|бульвар[ае]?|шоссе)\\s*[${L}\\p{N}. -]{2,40}?,?\\s*(?:д\\.|дом)\\s*\\d+[${L}]?(?:,?\\s*(?:кв\\.|квартира)\\s*\\d+)?`,
  'giu'
)

function withoutPhones(text: string): string {
  return text.replace(PHONE, (match) => {
    const digits = match.replace(/\D/g, '').length
    // Seven digits written as a local number, or anything from nine digits up: a span of years or a price has fewer.
    if (!((digits >= 9 && digits <= 15) || /^\d{3}[\s.-]\d{4}$/.test(match))) return match
    // A bracket that only opens belongs to the sentence, not to the number.
    return match.startsWith('(') && !match.includes(')') ? `(${CONTACT}` : CONTACT
  })
}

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
  out = withoutPhones(
    out
      .replace(ADDRESS, LINK)
      .replace(EMAIL, CONTACT)
      .replace(HANDLE, CONTACT)
      .replace(STREET, PLACE)
      .replace(STREET_RU, PLACE)
      .replace(NUMERIC_DATE, DATE)
      .replace(WORDED_DATE, DATE)
  )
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

/** What the generic reader may keep of a third party's post or comment in a thread that belongs to a study. */
export function researchExcerpt(text: string): string {
  return scrubText(text, EVIDENCE_LIMITS.quote)
}

/** A log line, a progress line or an error message of research work. */
export function scrubDiagnostic(text: unknown, options: ScrubOptions = {}): string {
  return scrubText(typeof text === 'string' ? text : String(text), EVIDENCE_LIMITS.diagnostic, options)
}

/** AI tasks that work on strangers' stories for a study carry this prefix; their progress lines and failures are scrubbed where every run is tracked. */
export const RESEARCH_TASK_PREFIX = 'research.'
export const isResearchTask = (label: string): boolean => label.startsWith(RESEARCH_TASK_PREFIX)
