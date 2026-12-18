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
/** Given names in informal posts are frequently written in lower case or capitals. */
const GIVEN = `\\p{L}{2,}(?:-\\p{L}{2,})?`

const EN_KIN =
  '(?:grand)?(?:sons?|daughters?)|step(?:son|daughter)|kids?|kiddos?|child(?:ren)?|bab(?:y|ies)|boys?|girls?|toddlers?|twins?|triplets?|newborn|infant|little\\s+one|niece|nephew|' +
  '\\d{1,2}\\s?-?\\s?(?:yo|y\\/o|y\\.?o\\.?|yrs?\\.?[- ]?old|years?[- ]old|months?[- ]old)'
const RU_KIN =
  'сын(?:а|у|ом|е|ок|очек|очка|ишка|ишку)?|доч(?:ь|ка|ери|ерью|ке|ку|кой|урка|урку|енька|еньку)|реб[её]н(?:ок|ка|ку|ком|ке)|малыш(?:а|у|ом|ка|ку|ке)?|' +
  'внук(?:а|у)?|внучк[аеуи]|мальчик(?:а|у)?|девочк[аеуи]|племянни(?:к|ка|ку|ца|цу|це)|двойняш(?:ки|ек)|близнец(?:ы|ов)'
const ES_KIN =
  'hij[oa]s?|niñ[oa]s?|beb[eé]s?|gemel[oa]s?|melliz[oa]s?|reci[eé]n\\s+nacid[oa]s?|de\\s+\\d{1,2}\\s+a[ñn]os(?:\\s+de\\s+edad)?'
const KIN = `(?:${EN_KIN}|${RU_KIN}|${ES_KIN})`
const MONTH_EN = '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)'
const MONTH_RU = '(?:январ[яь]|феврал[яь]|март[а]?|апрел[яь]|ма[яй]|июн[яь]|июл[яь]|август[а]?|сентябр[яь]|октябр[яь]|ноябр[яь]|декабр[яь])'
const MONTH_ES = '(?:ene(?:ro)?|feb(?:rero)?|mar(?:zo)?|abr(?:il)?|may(?:o)?|jun(?:io)?|jul(?:io)?|ago(?:sto)?|sep(?:tiembre)?|set(?:iembre)?|oct(?:ubre)?|nov(?:iembre)?|dic(?:iembre)?)'
const STREET_EN = '(?:Street|St|Avenue|Ave|Road|Rd|Boulevard|Blvd|Drive|Dr|Lane|Ln|Court|Ct|Way|Place|Pl|Terrace|Ter|Circle|Cir|Highway|Hwy|Parkway|Pkwy)'

/** Words that commonly follow the word for a child without naming the child. */
const NOT_A_NAME = new Set([
  'i', 'and', 'but', 'the', 'he', 'she', 'we', 'they', 'it', 'so', 'then', 'when', 'who', 'which', 'is', 'was', 'are', 'were', 'be', 'has', 'have', 'had', 'will', 'did', 'does', 'do', 'in', 'on', 'at', 'for', 'to', 'my', 'our', 'a', 'an', 'of', 'with', 'as', 'after', 'before', 'by', 'because', 'around', 'home', 'her', 'his', 'their',
  'mom', 'mum', 'dad', 'mommy', 'daddy', 'grandma', 'grandpa', 'santa', 'parent', 'mother', 'father', 'brother', 'sister', 'kid', 'child', 'son', 'daughter', 'named', 'called', 'name', 'wanted', 'wants', 'needed', 'needs', 'went', 'goes', 'got', 'gets', 'asked', 'said', 'told', 'loved', 'likes', 'liked', 'hated', 'cried', 'played', 'turned', 'turns', 'turning', 'party', 'birthday', 'parties', 'today', 'tomorrow', 'yesterday', 'lives', 'live', 'from', 'under', 'over', 'all', 'each', 'not', 'never', 'always', 'only', 'also', 'joined', 'call', 'see',
  'shower', 'showers', 'menu', 'menus', 'dance', 'enjoy', 'classes', 'class', 'activities', 'activity', 'entertainment', 'games', 'game', 'play', 'playground', 'care', 'caregiver', 'sitting', 'sitter', 'friendly', 'food', 'room', 'rooms', 'products', 'clothes', 'clothing', 'toys', 'equipment', 'package', 'packages', 'venue', 'venues', 'events', 'event', 'planning', 'celebration', 'celebrations', 'decor', 'decorations',
  'de', 'con', 'sin', 'que', 'es', 'son', 'está', 'están', 'tiene', 'tienen', 'cumplió', 'cumple', 'cumplen', 'para', 'en', 'del', 'la', 'el', 'las', 'los', 'fiesta', 'fiestas', 'pequeño', 'pequeña', 'mayor', 'menor', 'quería', 'quiere', 'juega', 'juegan', 'disfrutan', 'clases', 'menú', 'comida', 'actividades', 'juegos', 'он', 'она', 'мы', 'они', 'это', 'и', 'но', 'а', 'в', 'на', 'я', 'так', 'тогда', 'когда', 'не', 'зовут', 'по', 'имени', 'был', 'была', 'были', 'будет', 'хотел', 'хотела', 'сказал', 'сказала', 'ему', 'ей', 'им'
])

/** Where a child's name stands beside the word that says it is a child. Capture the entire adjacent list of names. */
const NAME_LIST = `(${GIVEN}(?:(?:\\s*,\\s*(?:(?:and|и|y)\\s+)?|\\s+(?:and|и|y|&)\\s+)${GIVEN})*)`
const PLURAL_KIN = new RegExp(`${BEFORE}(?:sons|daughters|grandsons|granddaughters|kids|kiddos|children|boys|girls|toddlers|twins|triplets|babies|двойняшки|близнецы|hij[oa]s|niñ[oa]s|beb[eé]s|gemel[oa]s|melliz[oa]s)${AFTER}`, 'iu')
const KIN_WORD = new RegExp(`^(?:${KIN})$`, 'iu')
// Age and family descriptors may occur in sequence ("my 5-year-old daughter Emma",
// "our newborn son Leo", "twin boys Liam and Noah"). Consume them before the name.
const CHILD_DESCRIPTION = `${KIN}${AFTER}(?:[,:]?\\s+${KIN}${AFTER})*`
const NAME_FINDERS = [
  // "my son Liam", "our 5yo, Mia", "daughter named Emma", "сына зовут Миша", "дочка Аня"
  new RegExp(`${BEFORE}${CHILD_DESCRIPTION}[,:]?\\s+(?:(?:is\\s+|was\\s+)?(?:named|called)\\s+|зовут\\s+|по\\s+имени\\s+|(?:se\\s+llama[n]?|llamad[oa]s?|de\\s+nombre)\\s+)?(?:\\(\\s*)?${NAME_LIST}${AFTER}`, 'giu'),
  // "the kids, who are called Noah …": the naming word within the same sentence as the child
  new RegExp(`${BEFORE}${KIN}${AFTER}[^.!?\\n]{0,40}?${BEFORE}(?:named|called|name\\s+is|name['’]s|зовут|по\\s+имени|se\\s+llama[n]?|llamad[oa]s?|de\\s+nombre)\\s+${NAME_LIST}${AFTER}`, 'giu'),
  // "Liam, our son"
  new RegExp(`${BEFORE}(${GIVEN}),?\\s+(?:my|our|his|her|their|мо[йяю]|наш[аеу]?|mi[s]?|nuest(?:ro|ra|ros|ras)|su[s]?)\\s+(?:${WORD}+\\s+)?${KIN}${AFTER}`, 'giu'),
  // "Emma's 5th birthday", "Liam's party"
  new RegExp(`${BEFORE}(${GIVEN})['’]s\\s+(?:\\w+\\s+)?(?:birthday|bday|b-day|party|christening|baptism|quince(?:a[nñ]era)?)${AFTER}`, 'giu'),
  // "Liam turned 5", "Миша исполнилось 5"
  new RegExp(`${BEFORE}(${GIVEN})\\s+(?:just\\s+|is\\s+|was\\s+)?(?:turn(?:ed|s|ing)|исполни(?:лось|тся)|исполняется|cumpli[oó]|cumple)\\s+\\d`, 'giu')
]

const escape = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** The names of children that a text gives away by the words around them. */
export function childNames(text: string): string[] {
  const names = new Set<string>()
  for (const finder of NAME_FINDERS) {
    for (const match of text.matchAll(finder)) {
      const list = match[1]?.split(/\s*,\s*(?:(?:and|и|y)\s+)?|\s+(?:and|и|y|&)\s+/iu) ?? []
      for (const name of PLURAL_KIN.test(match[0]) ? list : list.slice(0, 1)) {
        const lower = name.toLocaleLowerCase()
        // Common nouns and verbs after a broad child-related word are not evidence of a name.
        // Lower-case names remain recognized after strong singular kinship or explicit naming,
        // or in a punctuated list. Preserve normal phrases such as "kids enjoy parties".
        const explicit = /(?:named|called|name is|зовут|по имени|se llama|llamad[oa]|de nombre|[,:(])/iu.test(match[0])
        const strong = /(?:sons?|daughters?|grandsons?|granddaughters?|hij[oa]s?|сын|доч|\d|twins?|triplets?|gemel|melliz)/iu.test(match[0])
        const capitalized = name[0] !== lower[0]
        const ageAfter = /^(?:\s+|\)\s*)(?:turned|turns|cumpli[oó]|cumple)\s+\d/iu.test(text.slice((match.index ?? 0) + match[0].length))
        if (KIN_WORD.test(name) || (NOT_A_NAME.has(lower) && !(capitalized && (explicit || ageAfter)))) break
        if (!capitalized && !explicit && !strong) break
        names.add(name)
      }
    }
  }
  return [...names]
}

function withoutNames(text: string, names: readonly string[]): string {
  let out = text
  for (const raw of names) {
    const name = raw.trim()
    if (name.length < 2) continue
    const lower = name.toLocaleLowerCase()
    if (NOT_A_NAME.has(lower)) {
      // A reader can explicitly flag a name with the spelling of an ordinary word, such as Will. Preserve the ordinary lower-case word.
      const capital = lower[0]!.toLocaleUpperCase() + lower.slice(1)
      for (const form of new Set([capital, lower.toLocaleUpperCase()])) out = out.replace(new RegExp(`${BEFORE}${escape(form)}${AFTER}`, 'gu'), NAME)
    } else {
      out = out.replace(new RegExp(`${BEFORE}${escape(name)}${AFTER}`, 'giu'), NAME)
    }
  }
  return out
}

const ADDRESS = /\b(?:[a-z][a-z0-9+.-]*:\/\/|www\.)[^\s<>"')\]]+/gi
const EMAIL = /[\p{L}\p{N}._%+-]+\s*(?:@|\(\s*at\s*\)|\[\s*at\s*\])\s*[\p{L}\p{N}-]+(?:\s*(?:\.|\(\s*dot\s*\)|\[\s*dot\s*\])\s*[\p{L}\p{N}-]+)+/giu
const OBFUSCATED_EMAIL = /[\p{L}\p{N}._%+-]+\s+(?:at|arroba)\s+[\p{L}\p{N}-]+(?:\s+(?:dot|punto)\s+[\p{L}\p{N}-]+)+/giu
const SOCIAL_LINK = /(?<![\p{L}\p{N}@.])(?:instagram\.com|facebook\.com|fb\.com|t\.me|telegram\.me|tiktok\.com|snapchat\.com|discord\.gg|wa\.me|x\.com|twitter\.com|linkedin\.com)\/[^\s<>"')\]]+/giu
const HANDLE = new RegExp(`(?<![${L}\\p{N}_/@.])(?:@[${L}\\p{N}_.-]+|\\/?u\\/[${L}\\p{N}_-]+)`, 'gu')
const SOCIAL_PLATFORM = '(?:IG|Instagram|Discord|Telegram|TikTok|Snapchat|Facebook|WhatsApp|Twitter|Reddit)'
const SOCIAL_HANDLE = new RegExp(
  `${BEFORE}(?:${SOCIAL_PLATFORM}(?:\\s+(?:handle|username|user\\s+name|account))?\\s*(?:[:=]\\s*|(?:is|as)\\s+)|` +
  `${SOCIAL_PLATFORM}\\s+(?:handle|username|user\\s+name)\\s+|${SOCIAL_PLATFORM}\\s+(?=[${L}\\p{N}_.-]*${L})(?=[${L}\\p{N}_.-]*(?:[_.-][${L}\\p{N}]|\\d))|Discord\\s+(?=[${L}\\p{N}_.-]+#\\d{4})|` +
  `(?:my|our)\\s+(?:handle|username|user\\s+name)\\s*(?:is\\s+|[:=]\\s*))(?:@)?[${L}\\p{N}_.-]+(?:#\\d{4})?`, 'giu'
)
const CONTACT_INSTRUCTION = new RegExp(
  `(?:DM|message|contact|find|reach|follow|write|escr[ií]beme|cont[aá]ctame|b[uú]scame|s[ií]gueme)\\s+(?:(?:me|us)\\s+)?(?:on|via|in|en|por)\\s+${SOCIAL_PLATFORM}\\s+(?:as\\s+)?[${L}\\p{N}_.-]+(?:#\\d{4})?`, 'giu'
)
const NUMERIC_DATE = /(?<![\d./-])(?:\d{4}[./-]\d{1,2}[./-]\d{1,2}|\d{1,2}[./-]\d{1,2}[./-](?:\d{4}|\d{2}))(?![\d/-]|\.\d)/g
const DATE_SEP = '(?:\\s+|[-./])'
const DATE_YEAR = '(?:\\s*,?\\s+|[-./])\\d{4}(?!\\d)'
const WORDED_DATE = new RegExp(
  `${BEFORE}(?:${MONTH_EN}\\.?${DATE_SEP}\\d{1,2}(?!\\d)(?:st|nd|rd|th)?(?:${DATE_YEAR})?|\\d{1,2}(?:st|nd|rd|th)?${DATE_SEP}(?:of\\s+)?${MONTH_EN}${AFTER}\\.?(?:${DATE_YEAR})?|\\d{1,2}${DATE_SEP}(?:de\\s+)?${MONTH_ES}${AFTER}\\.?(?:(?:\\s+de\\s+|${DATE_SEP})\\d{4}(?!\\d))?|${MONTH_ES}\\.?${DATE_SEP}\\d{1,2}(?!\\d)(?:(?:\\s+de\\s+|${DATE_SEP})\\d{4}(?!\\d))?|\\d{1,2}(?:-?го)?\\s+${MONTH_RU}${AFTER}(?:\\s+\\d{4}(?!\\d))?(?:\\s*(?:г\\.|года))?)`,
  'giu'
)
// Match complete conventional numbers individually before finding local or unusual forms.
const GROUPED_PHONE = /(?<![\p{L}\p{N}$€£₽#])(?:\+\d{1,3}[ .-]+)?(?:\(\d{3}\)|\d{3})[ .-]+\d{3}[ .-]+\d{4}(?![\p{L}\p{N}%])/gu
const PHONE = /(?<![\p{L}\p{N}$€£₽#])\+?\(?\d[\d\s().-]{5,}\d(?![\p{L}\p{N}%])/gu
// House numbers and street names are personal data even in informal lower-case messages.
const STREET = new RegExp(
  `${BEFORE}\\d{1,6}\\s+(?!(?:hours?|minutes?|seconds?|times?|days?|weeks?|months?|years?|kids?|children|people|miles?|km|meters?)\\b)(?:(?:${L}[${L}\\p{N}'’.-]*|\\d+(?:st|nd|rd|th))\\s+){1,4}${STREET_EN}${AFTER}\\.?(?:,?\\s*(?:apt|apartment|suite|ste|unit|#)\\.?\\s*[${L}\\p{N}-]+)?`,
  'giu'
)
const STREET_ES = new RegExp(
  `${BEFORE}(?:calle|avenida|avda\\.|av\\.|carrera|paseo)\\s+[${L}\\p{N}. -]{2,40}?,?\\s*(?:n[oº°.]?\\s*|#\\s*)?\\d{1,6}(?:,?\\s*(?:piso|depto\\.|apartamento)\\s*[${L}\\p{N}-]+)?`,
  'giu'
)
const STREET_RU = new RegExp(
  `${BEFORE}(?:ул\\.|улиц[аеыу]|проспект[ае]?|пр-т|пр\\.|пер\\.|переул(?:ок|ке)|бульвар[ае]?|шоссе)\\s*[${L}\\p{N}. -]{2,40}?,?\\s*(?:д\\.|дом)\\s*\\d+[${L}]?(?:,?\\s*(?:кв\\.|квартира)\\s*\\d+)?`,
  'giu'
)

function withoutPhones(text: string): string {
  return text.replace(GROUPED_PHONE, CONTACT).replace(PHONE, (match, offset: number, original: string) => {
    const digits = match.replace(/\D/g, '').length
    // Local numbers can have seven or eight digits without separators. Retain explicit year ranges.
    const monetaryRange = /^\d{4,6}\s*[-–]\s*\d{4,6}$/.test(match) &&
      /(?:paid|price|spend|spent|cost|budget|pay|pago|pag[oó]|precio|cost[oó]|presupuesto|(?:package|service|venue|party|rental|booking|quote|plan)\s+for)\s*[:=]?\s*$/iu.test(original.slice(Math.max(0, offset - 32), offset))
    if (digits < 7 || digits > 15 || monetaryRange || /^(?:19|20)\d{2}\s*-\s*(?:19|20)\d{2}$/.test(match)) return match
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
      .replace(EMAIL, CONTACT)
      .replace(OBFUSCATED_EMAIL, CONTACT)
      .replace(ADDRESS, LINK)
      .replace(SOCIAL_LINK, LINK)
      .replace(SOCIAL_HANDLE, CONTACT)
      .replace(CONTACT_INSTRUCTION, CONTACT)
      .replace(HANDLE, CONTACT)
      .replace(STREET, PLACE)
      .replace(STREET_RU, PLACE)
      .replace(STREET_ES, PLACE)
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
