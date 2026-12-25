// Contacts in a stranger's words: e-mail, links, account names and telephone numbers (see the rules in `scrub.ts`).

import { AFTER, BEFORE, CONTACT, L, LINK } from './scrub-marks'
import { NOT_A_NAME } from './scrub-names'

const HOST_END = '(?:com|net|org|ee|me|io|co|ly|gg|link|bio|tv|app|page|site|us|uk|ca|au|ru|es|mx|info|shop|store|xyz|to|be|cc)'
const ADDRESS = /\b(?:[a-z][a-z0-9+.-]*:\/\/|www\.)[^\s<>"')\]]+/gi
const EMAIL = /[\p{L}\p{N}._%+-]+\s*(?:@|\(\s*at\s*\)|\[\s*at\s*\])\s*[\p{L}\p{N}-]+(?:\s*(?:\.|\(\s*dot\s*\)|\[\s*dot\s*\])\s*[\p{L}\p{N}-]+)+/giu
const SPELLED = '[\\p{L}\\p{N}_%+-]+'
const OBFUSCATED_EMAIL = new RegExp(`${SPELLED}(?:\\s+(?:dot|punto|точка)\\s+${SPELLED})*\\s+(?:at|arroba|собака)\\s+[\\p{L}\\p{N}-]+(?:\\s+(?:dot|punto|точка)\\s+[\\p{L}\\p{N}-]+)+`, 'giu')
/** An address without "https://": a host and a path ("instagram.com/jane", "linktr.ee/jane"). */
const BARE_LINK = new RegExp(`(?<![\\p{L}\\p{N}@./-])(?:[a-z0-9-]+\\.)+${HOST_END}\\/[^\\s<>"')\\]]+`, 'giu')
const HANDLE = new RegExp(`(?<![${L}\\p{N}_/@.])(?:@[${L}\\p{N}_.-]+|\\/?u\\/[${L}\\p{N}_-]+)`, 'gu')
export const PLATFORM =
  '(?:Instagram|Insta|IG|Facebook|FB|Messenger|Telegram|TG|WhatsApp|Snapchat|Snap|TikTok|Discord|Twitter|Kik|Venmo|Cash\\s?App|Zelle|PayPal|WeChat|Viber|Signal|Skype|LinkedIn|Threads|Reddit|' +
  'инстаграм[а-яё]*|инст[аеу]|телеграм[а-яё]*|телег[аеу]|тг|ватсап[а-яё]*|вотсап[а-яё]*|вайбер[а-яё]*|вк|вконтакте)'
const SHORT_PLATFORM = '(?:IG|Insta|TG|Snap|SC|FB|Kik|WA|тг|инста|вк)'
export const HANDLE_KIND = '(?:handle|username|user\\s+name|account|profile|id|nick(?:name)?|ник|usuario|cuenta)'
const NICK = `@?[${L}\\p{N}_](?:[${L}\\p{N}_.-]*[${L}\\p{N}_])?(?:#\\d{4})?`
const STOP_HERE = `\\s*(?:$|[,.;:)!?]|\\s(?:or|and|y|o|и|или)${AFTER})`
const STOP = `(?=${STOP_HERE})`
/** The account name is the last word of its phrase: "tg: janedoe", not "Instagram: great for ads". */
const ENDS = new RegExp(`^${STOP_HERE}`, 'iu')
export const MINE = '(?:my|our|mi|nuestr[oa]|мой|моя|мо[её]|наш[а]?)'
export const REACH = '(?:DM|PM|message|msg|text|contact|find|reach|follow|add|write|ping|hmu|hit|call|email|e-mail|escr[ií]beme|cont[aá]ctame|b[uú]scame|s[ií]gueme|пиши(?:те)?|напиши(?:те)?|ищи(?:те)?)'

/** A word that reads as an account name by itself: it has a digit, an underscore, a dot inside, an "@" or a Discord number. */
const looksLikeHandle = (nick: string): boolean => /\p{L}/u.test(nick) && /[_\d@#]|\p{L}\.\p{L}/u.test(nick)
const plainWord = (nick: string): boolean => NOT_A_NAME.has(nick.toLocaleLowerCase())

/** An account name by its form, or any word but an everyday one when its phrase ends with it. */
const handleOrLastWord = (nick: string, stops: boolean): boolean => looksLikeHandle(nick) || (stops && !plainWord(nick))

const SOCIAL: [RegExp, (nick: string, stops: boolean) => boolean][] = [
  // "IG: jane_doe", "tg: janedoe", "Telegram username party_jane", "Instagram handle is jane"
  [new RegExp(`${BEFORE}${PLATFORM}(?:\\s+${HANDLE_KIND})?\\s*[:=]\\s*(${NICK})`, 'giu'), handleOrLastWord],
  [new RegExp(`${BEFORE}${PLATFORM}\\s+${HANDLE_KIND}\\s+(?:(?:is|es)\\s+)?(${NICK})`, 'giu'), handleOrLastWord],
  // "my insta is mia_mom22": a possessive says a contact is being given
  [new RegExp(`(?<=${BEFORE}${MINE}\\s+)${PLATFORM}(?:\\s+${HANDLE_KIND})?\\s+(?:(?:is|es|as)\\s+|[-–—]\\s*)?(${NICK})`, 'giu'), handleOrLastWord],
  // "find me on Instagram as jane.doe", "DM me on IG jane_doe"
  [new RegExp(`(?<=${BEFORE}${REACH}\\s+(?:(?:me|us)\\s+)?(?:on|via|in|at|through|en|por|в|на)\\s+)${PLATFORM}\\s+(?:as\\s+|at\\s+)(${NICK})`, 'giu'), (nick) => !plainWord(nick)],
  // "Discord jane#1234", "IG jane_doe": the word beside the platform is an account name by its form
  [new RegExp(`${BEFORE}${PLATFORM}\\s+(${NICK})`, 'giu'), (nick) => looksLikeHandle(nick)],
  // "DM me on Instagram partyplanner": the whole instruction is the contact
  [new RegExp(`${BEFORE}${REACH}\\s+(?:(?:me|us)\\s+)?(?:on|via|in|at|through|en|por|в|на)\\s+${PLATFORM}\\s*:?\\s+(${NICK})`, 'giu'), (nick, stops) => stops && !plainWord(nick)],
  // "snap me: coolmom", "insta me @jane"
  [new RegExp(`${BEFORE}(?:snap|insta|ig|kik|venmo|dm|pm|message|text|add|follow|find)\\s+(?:me|us)\\s*[:@]\\s*(${NICK})`, 'giu'),
    (nick, stops) => handleOrLastWord(nick, stops && !/^\d/.test(nick))],
  [new RegExp(`${BEFORE}(?:snap|insta|ig|kik|venmo|dm|pm|message|text|add|follow|find)\\s+(?:me|us)\\s+(?:at|on)\\s+(${NICK})`, 'giu'), (nick) => looksLikeHandle(nick)],
  // "ig janedoe" as a whole note or one item of a list
  [new RegExp(`(?<=^\\s*|[,;.(]\\s*|${BEFORE}(?:or|and|y|o|и|или)\\s+)${SHORT_PLATFORM}\\s+(${NICK})${STOP}`, 'giu'), (nick) => !plainWord(nick)],
  // "my handle: jane_mom", "our username is partymom"
  [new RegExp(`${BEFORE}${MINE}\\s+${HANDLE_KIND}\\s*(?:(?:is|es)\\s+|[:=]\\s*)(${NICK})`, 'giu'), (nick) => !plainWord(nick)]
]

/** The text without e-mail addresses, links, account names and handles. */
export function withoutAccounts(text: string): string {
  const out = text.replace(EMAIL, CONTACT).replace(OBFUSCATED_EMAIL, CONTACT).replace(ADDRESS, LINK).replace(BARE_LINK, LINK)
  return withoutSocial(out).replace(HANDLE, CONTACT)
}

function withoutSocial(text: string): string {
  let out = text
  for (const [pattern, accepts] of SOCIAL) {
    out = out.replace(pattern, (match: string, nick: string, at: number, whole: string) => (accepts(nick, ENDS.test(whole.slice(at + match.length))) ? CONTACT : match))
  }
  return out
}

// Complete conventional numbers are matched one by one before local or unusual forms.
const GROUPED_PHONE = /(?<![\p{L}\p{N}$€£₽#])(?:\+\d{1,3}[ .-]+)?(?:\(\d{3}\)|\d{3})[ .-]+\d{3}[ .-]+\d{4}(?![\p{L}\p{N}%])/gu
const PHONE = /(?<![\p{L}\p{N}$€£₽#])\+?\(?\d[\d\s().-]{5,}\d(?![\p{L}\p{N}%])/gu
const PHONE_WORD =
  '(?:call(?:ing)?|phones?|tel|telephone|text(?:ing)?|txt|cell|mobile|numbers?|whats\\s?app|viber|signal|contact|reach|ring|dial|fax|sms|ll[aá]m[a-zé]*|tel[eé]fono|m[oó]vil|celular|n[uú]mero|' +
  'тел|телефон[а-яё]*|звони(?:те)?|позвони(?:те)?|номер[а-яё]*|моб[а-яё.]*)'
/** A word for a telephone directly before the number: "call me on …", "number: …", "phones …, … and …". */
const PHONE_SAID = new RegExp(
  `(?:${BEFORE}${PHONE_WORD}|[#☎📞])[^\\p{L}\\p{N}\\[]*(?:(?:me|us|him|her|them|at|on|is|now|or|and|to|my|our|the|number|cell|phone|y|o|al|и|или|по|\\[contact\\]|[\\d().+-]+)[^\\p{L}\\p{N}\\[]+){0,8}$`, 'iu')
const PHONE_SAID_AFTER = new RegExp(`^\\s*(?:is|es|[-–—(])?\\s*(?:(?:my|our|mi|her|his|the)\\s+)?(?:cell|number|phone|mobile|whatsapp|tel[eé]fono|celular)${AFTER}`, 'iu')
const PRICE_BEFORE =
  /(?:[$€£₽~≈]|(?:paid|pay|pays|cost|costs|price|priced|prices|spent|spend|budget|for|about|around|approx|approximately|total|fee|fees|charged?|quoted?|over|under|pagu[eé]|pagamos|pag[oó]|cost[oó]|precio|presupuesto|за|стоил[а-яё]*|заплат[а-яё]*|цена|бюджет)(?:\s+(?:of|was|is|about|around|de|в))?\s*[:=]?)\s*$/iu
const PRICE_AFTER = /^\s*(?:[$€£₽]|usd|eur|gbp|cad|aud|rub|mxn|dollars?|bucks|pesos|euros?|pounds|руб[а-яё.]*|р\.|тыс[а-яё.]*|k\b|per\b|each\b|total\b|a\s+(?:kid|child|head|person|party)\b)/iu

/** The gap whose digits before it come nearest to `target`, among the gaps after the last cut; -1 when none is left. */
function nearestGap(digitsThrough: readonly number[], target: number, lastCut: number): number {
  let best = -1
  // The run starts and ends with a number, so the gaps are the tokens at odd places.
  for (let at = 1; at < digitsThrough.length - 1; at += 2) {
    if (at <= lastCut) continue
    if (best < 0 || Math.abs(digitsThrough[at - 1]! - target) < Math.abs(digitsThrough[best - 1]! - target)) best = at
  }
  return best
}

/** The run cut at the given gaps. The gaps are kept as pieces of their own. */
function cutAt(tokens: readonly string[], cuts: readonly number[]): string[] {
  const pieces: string[] = []
  let from = 0
  for (const cut of cuts) {
    pieces.push(tokens.slice(from, cut).join(''), tokens[cut]!)
    from = cut + 1
  }
  pieces.push(tokens.slice(from).join(''))
  return pieces
}

/**
 * Several numbers written one after another ("5555-1234 5555-5678", "9123 4567 9123 4568") are matched as one run. No telephone number has more than
 * fifteen digits, so a longer run is cut at the gaps between its numbers, as evenly as the gaps allow, and each number is judged alone.
 */
function separateNumbers(run: string): string[] {
  const total = run.replace(/\D/g, '').length
  const wanted = Math.ceil(total / 15)
  const tokens = run.match(/\S+|\s+/g) ?? [run]
  if (wanted < 2 || tokens.length < 3) return [run]
  let seen = 0
  const digitsThrough = tokens.map((token) => (seen += token.replace(/\D/g, '').length))
  const cuts: number[] = []
  for (let part = 1; part < wanted; part++) {
    const gap = nearestGap(digitsThrough, (total * part) / wanted, cuts.at(-1) ?? 0)
    if (gap < 0) return [run]
    cuts.push(gap)
  }
  return cutAt(tokens, cuts)
}

/**
 * Eight digits in two groups of four ("9123 4567") are a local number: nobody writes a price or a range that way, except as an ascending range
 * beside a word for money ("paid 1500 2000") or as two years.
 */
const fourAndFour = (match: string): RegExpExecArray | null => /^(\d{4})[ .](\d{4})$/.exec(match)
const isYear = (digits: string): boolean => /^(?:19|20)\d{2}$/.test(digits)

/** Two groups of digits are as often a range ("1500-2000", "2019-2024") as a local number: they have not the shape of a telephone number. */
function shapedAsPhone(match: string): boolean {
  if (match.startsWith('+') || /\(\d+\)/.test(match)) return true
  const groups = match.match(/\d+/g) ?? []
  if (groups.length >= 3 || groups.length === 1) return true
  const pair = fourAndFour(match)
  return pair !== null && !(isYear(pair[1]!) && isYear(pair[2]!))
}

/** A long figure beside a word for money is a price. */
function saidAsPrice(match: string, before: string, after: string): boolean {
  if (!PRICE_BEFORE.test(before) && !PRICE_AFTER.test(after)) return false
  const pair = fourAndFour(match)
  return pair === null || Number(pair[1]) < Number(pair[2])
}

/** What one number is: a telephone number (the contact marker) or something that only looks like one (the number as it was). */
function numberOrContact(match: string, before: string, after: string, priceBefore = before): string {
  const digits = match.replace(/\D/g, '').length
  if (digits < 7 || digits > 15) return match
  // A range or a price is a telephone number only when the text says so.
  const said = PHONE_SAID.test(before) || PHONE_SAID_AFTER.test(after)
  if (!said && (!shapedAsPhone(match) || saidAsPrice(match, priceBefore, after))) return match
  // A bracket that only opens belongs to the sentence, not to the number.
  return match.startsWith('(') && !match.includes(')') ? `(${CONTACT}` : CONTACT
}

/** The text without telephone numbers. */
export function withoutPhones(text: string): string {
  return text.replace(GROUPED_PHONE, CONTACT).replace(PHONE, (match, offset: number, original: string) => {
    // A piece that is still longer than a telephone number is cut again.
    const cut = (run: string): string[] => {
      const parts = separateNumbers(run)
      return parts.length === 1 ? parts : parts.flatMap((part) => (/^\s+$/.test(part) ? [part] : cut(part)))
    }
    const pieces = cut(match)
    const tail = original.slice(offset + match.length, offset + match.length + 32)
    const runBefore = original.slice(Math.max(0, offset - 80), offset)
    let before = runBefore
    let priceBefore = runBefore
    let out = ''
    pieces.forEach((piece, index) => {
      // A gap between two numbers is kept as it was; the numbers before a number are part of what stands before it. A list of prices beside one word
      // for money ("cost 1500 2000 2500 3000") stays a list: the word still counts for the next number while the numbers before it were kept.
      const gap = /^\s+$/.test(piece)
      const kept = gap ? piece : numberOrContact(piece, before, pieces.slice(index + 1).join('') + tail, priceBefore)
      out += kept
      before += kept
      if (!gap && kept !== piece) priceBefore = before
    })
    return out
  })
}
