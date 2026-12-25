// Reading of the campaign's mail by local rules (REQ-034): which sent letter a message belongs to, what kind it is and what it seems to say.
// Pure functions over a message in memory. The text of a message is data: nothing in it is followed, opened or handed to a model.
import type { Company, HumanLabel, LinkBasis, MailKind, Send } from '../../shared/outreach'
import type { Id } from '../../shared/types'
import { domainOf, sharedHost } from './addresses'
import type { MailItem } from './mail-port'

export { domainOf, plainDomain, sharedHost } from './addresses'

export const bareId = (id: string | null | undefined): string => (id ?? '').trim().replace(/^<|>$/g, '').toLowerCase()

/** What a person wrote now, without the letter it answers: our own wording of refusal is quoted in every reply and must not be read as theirs. */
export function ownWords(text: string): string {
  const lines = text.replace(/\r/g, '').split('\n')
  const kept: string[] = []
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]!
    const two = `${line} ${lines[i + 1] ?? ''}`
    if (/^\s*(?:-{2,}\s*(?:original message|forwarded message|исходное сообщение|пересылаемое сообщение)|_{10,})/i.test(line)) break
    if (/^\s*(?:on\b.{4,200}\bwrote:|.{0,120}\d{4}.{0,120}(?:пишет|написал(?:\(а\)|а)?):)\s*$/i.test(line) || /^\s*on\b.{4,200}\bwrote:\s*$/i.test(two)) break
    if (/^\s*from:\s.+/i.test(line) && /^\s*(?:sent|date|to):\s/i.test(lines[i + 1] ?? '')) break
    if (/^\s*>/.test(line)) continue
    kept.push(line)
  }
  return kept.join('\n').trim()
}

const MAILER = /^(?:mailer-daemon|postmaster|mail-daemon|bounce[s]?|no-?reply-?bounce)\b/i
export const fromServer = (item: MailItem): boolean => MAILER.test(item.from) || /multipart\/report/i.test(item.contentType)

/** What a mail server says became of a letter. */
function noticeKind(item: MailItem): MailKind {
  const words = `${item.subject}\n${item.text}`
  const failed = /^\s*action:\s*failed/im.test(item.text)
  if (/^\s*action:\s*delayed/im.test(item.text) || (!failed && /\bdelay(?:ed)?\b|will (?:keep|continue) trying|temporar(?:y|ily)|доставка задерж/i.test(words))) return 'delayed'
  if (failed || /\b5\.\d{1,3}\.\d{1,3}\b|\b55\d\b|address not found|undeliver|delivery (?:has )?failed|could(?:n't| not) be delivered|не (?:был[оа]? )?доставлен/i.test(words)) return 'bounced'
  return 'unknown'
}

/** Whether the headers say that a program wrote the message. Some programs only ask for no automatic reply: that counts together with words of absence. */
function markedAutomatic(headers: MailItem['headers'], away: boolean): boolean {
  const auto = headers['auto-submitted'] ?? ''
  if (auto !== '' && auto !== 'no') return true
  if ('x-autoreply' in headers || 'x-autorespond' in headers) return true
  return /auto[_-]?reply/i.test(headers['precedence'] ?? '') || ('x-auto-response-suppress' in headers && away)
}

export function kindOf(item: MailItem): { kind: MailKind; returnAt: string | null } {
  if (fromServer(item)) return { kind: noticeKind(item), returnAt: null }
  const own = ownWords(item.text)
  const words = `${item.subject}\n${own}`
  const away = /out of (?:the )?office|on (?:vacation|holiday|annual leave|parental leave|leave)|away from (?:the )?office|currently away|will be back|i am away|i'm away|нет на месте|в отпуске|отсутству/i.test(words)
  // A subject that opens with it is written by the mailbox, not by a person who answers.
  const said = /^(?:automatic reply|auto(?:matic)?[- ]?(?:reply|response)|out of (?:the )?office|away from (?:the )?office|автоответ|автоматический ответ|(?:я )?(?:вне офиса|нет на месте|в отпуске))/i.test(item.subject.trim())
  if (said || markedAutomatic(item.headers, away)) return away ? { kind: 'away', returnAt: returnDate(words, item.at) } : { kind: 'auto', returnAt: null }
  // Without the mark of a program an "I am away" may be written by a person: it is not counted as an automatic reply.
  return { kind: own || item.subject.trim() ? 'human' : 'unknown', returnAt: null }
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
const RU_MONTHS = ['январ', 'феврал', 'март', 'апрел', 'ма', 'июн', 'июл', 'август', 'сентябр', 'октябр', 'ноябр', 'декабр']
/** The month a word names, counted from 0; -1 when it names none. */
function monthOf(name: string): number {
  const month = MONTHS.indexOf(name.slice(0, 3))
  return month < 0 ? RU_MONTHS.findIndex((m) => name.startsWith(m)) : month
}
/** The day a phrase opens with, as "March 3, 2026" or "3 March"; the year only when it is said. */
function dayNamed(at: string): { month: number; day: number; year: string | undefined } | null {
  const mdy = /^([a-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(\d{4}))?/.exec(at)
  if (mdy) return { month: monthOf(mdy[1]!), day: Number(mdy[2]), year: mdy[3] }
  const dmy = /^(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?([a-zа-яё]{2,9})\.?(?:,?\s+(\d{4}))?/.exec(at)
  return dmy && { month: monthOf(dmy[2]!), day: Number(dmy[1]), year: dmy[3] }
}
/** The day somebody says they are back, as YYYY-MM-DD; null when no day is said in words that can be read for sure. */
export function returnDate(words: string, receivedAt: string): string | null {
  const near = /(?:until|till|back(?: in the office)?(?: on)?|return(?:ing)?(?: on| to the office on)?|through|до|вернусь|вернётся)\s+(?:on\s+)?(?:mon|tues|wednes|thurs|fri|satur|sun)?(?:day)?,?\s*(.{0,30})/gi
  const received = new Date(receivedAt)
  for (const match of words.matchAll(near)) {
    const at = match[1]!.toLowerCase()
    const iso = /^(\d{4})-(\d\d)-(\d\d)/.exec(at)
    if (iso) return iso[0]
    const named = dayNamed(at)
    if (!named || named.month < 0 || named.day < 1 || named.day > 31) continue
    const { month, day, year } = named
    let y = year ? Number(year) : received.getUTCFullYear()
    if (!year && Date.UTC(y, month, day) < received.getTime() - 86_400_000) y += 1
    return new Date(Date.UTC(y, month, day)).toISOString().slice(0, 10)
  }
  return null
}

// "Do not contact me" is a request; "do not send a quote yet" is not, nor is "we do not write code". What the verb is about decides.
const NOT_OURS = "(?<!\\b(?:we|i|they)\\s)(?<!\\b(?:we|i|they)\\s(?:really|usually|generally)\\s)"
const TO_US = "(?=\\s*(?:$|[.!,;)\\n]|(?:to\\s+)?(?:me|us|this address|my (?:address|e-?mail|inbox)|our (?:company|agency|team|staff|office|studio|firm|people)|any(?:one|body)|again|any ?more|any longer|any further|in (?:the )?future|further|here)\\b))"
const STOP = new RegExp([
  `${NOT_OURS}\\b(?:do not|don't|dont|never|please not)\\s+(?:ever\\s+)?(?:contact|e-?mail|write|message|call|reach out|get in touch)${TO_US}`,
  `\\b(?:stop|cease|quit)\\s+(?:contacting|e-?mailing|writing|messaging|calling|reaching out)${TO_US}`,
  "\\b(?:stop|do not|don't|dont)\\s+(?:send(?:ing)?)\\s+(?:(?:me|us)\\s+)?(?:any\\s+|more\\s+|further\\s+|these\\s+|such\\s+)*(?:e-?mails?|messages?|letters?|mail|anything|(?:me|us)\\s+(?:any\\s+)?more)\\b",
  "\\b(?:prefer|rather|like|want|wish|care)\\s+not\\s+(?:to\\s+)?(?:hear from|be contacted|receive|get (?:any|more|these|e-?mails)|be e-?mailed)", "\\b(?:do not|don't|dont|no longer)\\s+(?:want|wish|care)\\s+to\\s+(?:hear from|be contacted|receive|get (?:any|more|these|e-?mails))",
  "\\bno longer\\s+(?:contact|e-?mail|write to)\\s+(?:me|us)\\b", "\\bleave (?:me|us) alone\\b", "\\bopt(?:ing)?(?: me| us)?[- ]out\\b", "\\bunsubscribe\\b", "\\bremove (?:me|us|my (?:address|e-?mail|name)|our (?:address|company|agency|domain))\\b", "\\btake (?:me|us) off\\b",
  "\\bno (?:more|further) (?:e-?mails?|messages|contact|letters)\\b", "^\\W*(?:please\\s+)?stop(?:\\s+please|\\s+it)?\\W*(?:$|\\n)",
  "(?<![а-яё])(?:больше\\s+)?не\\s+(?:пишите|писать|присылайте|присылать|беспокойте|беспокоить|звоните|связывайтесь)(?![а-яё])", "прекратите\\s+(?:писать|присылать|рассылк|звонить)", "отпишите", "удалите\\s+(?:меня|нас|мой адрес|наш адрес)", "^\\W*стоп\\W*(?:$|\\n)"
].join('|'), 'i')
/** For a time or on a condition: it may be a request to wait, so the owner decides what it means. */
const FOR_NOW = /\b(?:do not|don't|dont)\s+(?:contact|e-?mail|write|message|call|reach out)[^.!?\n]*\b(?:yet|until|till|before|for now|right now)\b|не\s+(?:пишите|присылайте|звоните)[^.!?\n]*(?:пока|до\s)|пока\s+не\s+(?:пишите|присылайте|звоните)/i
const EVERYBODY = /\bany(?:one|body)\b[^.!?\n]{0,40}\b(?:here|at|in|from|on)\b|\bany of us\b|\b(?:whole|entire) (?:company|agency|team|office|studio|firm)\b|\bour (?:company|agency|team|staff|office|studio|firm|domain|people)\b|(?:никому|всей|нашей|нашу|наше|наш)\s+(?:из\s+)?(?:нас|нам|у нас|компани|агентств|команд|студи|домен)/i
/** Whether a request to stop names the whole company: then it holds for all of its addresses (REQ-034). */
export const stopsCompany = (text: string): boolean => ownWords(text).replace(/[’‘]/g, "'").split(/[.!?\n]+/).some((s) => STOP.test(s) && EVERYBODY.test(s))

const RULES: { label: HumanLabel; rule: string; test: RegExp }[] = [
  { label: 'stop', rule: 'Asks not to be written to', test: STOP },
  { label: 'refusal', rule: 'Says no', test: /\bnot interested\b|\bno,? thank(?:s| you)\b|\bwe(?:'ll| will)? pass\b|\bnot (?:a (?:good )?fit|for us|looking)\b|\bdon't need\b|\bhave (?:our own|in-house)\b|не интересн|не нужн|нет,? спасибо/i },
  { label: 'example', rule: 'Asks to see an example', test: /\b(?:send|share|show|see|have)\b[^.?!\n]{0,60}\b(?:examples?|samples?|demo|portfolio|something you(?:'ve| have) (?:built|done))\b|(?:пришлите|покажите|посмотреть)[^.?!\n]{0,40}(?:пример|образец|демо)/i },
  { label: 'task', rule: 'Describes something to build', test: /\b(?:we|our client|the client|client) (?:needs?|wants?|would (?:like|need))\b|\bcould you (?:build|make|create|put together)\b|\bwe have a (?:project|pitch)\b|(?:нам|клиенту) (?:нужн|нужен)|(?:можете|могли бы вы) (?:сделать|собрать)/i },
  { label: 'redirect', rule: 'Names somebody else to write to', test: /\b(?:reach out to|please contact|get in touch with|best person|copying|cc'?ing|cc'd|forward(?:ed|ing) (?:this|your))\b|(?:обратитесь к|напишите (?:ему|ей|нашему))/i },
  { label: 'interest', rule: 'Sounds interested', test: /\b(?:interested|sounds (?:good|great|interesting)|would love|happy to (?:chat|talk|discuss)|let's (?:talk|chat|set up)|tell me more)\b|интересно|давайте (?:обсудим|созвонимся)/i }
]
/** The labels local rules propose for a message of a person, each with the rule that gave it. The owner confirms what it means. */
export function labelsOf(text: string): { labels: HumanLabel[]; rules: string[] } {
  const words = ownWords(text).replace(/[’‘]/g, "'")
  if (FOR_NOW.test(words)) return { labels: ['unclear'], rules: ['Asks not to be written to for now'] }
  const found = RULES.filter((r) => r.test.test(words))
  const negated = found.some((r) => r.label === 'refusal' || r.label === 'stop')
  const kept = found.filter((r) => !(negated && r.label === 'interest'))
  if (kept.length) return { labels: kept.map((r) => r.label), rules: kept.map((r) => r.rule) }
  if (/\?/.test(words)) return { labels: ['question'], rules: ['Asks a question'] }
  return { labels: ['unclear'], rules: [] }
}

export interface Match {
  link: 'linked' | 'review'
  basis: LinkBasis
  companyId: Id | null
  sendId: Id | null
}

/** A report of a mail server: it names the letter it is about by its id or its thread, and the address the letter did not reach. */
function matchOfReport(item: MailItem, ids: Set<string>, sends: Send[]): Match | null {
  const text = item.text.toLowerCase()
  const named = sends.filter((s) => (s.messageId && (ids.has(bareId(s.messageId)) || text.includes(bareId(s.messageId)))) || (s.threadId && s.threadId === item.threadId))
  const failed = /final-recipient:\s*(?:rfc822;)?\s*<?([^\s<>;]+@[^\s<>;]+)>?/i.exec(item.text)?.[1]?.toLowerCase() ?? null
  const exact = named.find((s) => (failed ? failed === s.to : text.includes(s.to)))
  if (exact) return { link: 'linked', basis: 'report', companyId: exact.companyId, sendId: exact.id }
  const guess = named[0] ?? sends.find((s) => failed === s.to || text.includes(s.to))
  return guess ? { link: 'review', basis: named.length ? 'conflict' : 'address', companyId: guess.companyId, sendId: guess.id } : null
}

/** Two letters to different companies in one thread, or ids and thread that name different companies: the owner decides. */
function companiesConflict(byId: Send[], byThread: Send[]): boolean {
  const companies = new Set((byId.length ? byId : byThread).map((s) => s.companyId))
  if (companies.size > 1) return true
  return byId.length > 0 && byThread.length > 0 && !byThread.some((s) => companies.has(s.companyId))
}

/** An answer: the ids of the message it answers come first, then the provider's thread. Null when it answers none of the letters. */
function matchOfAnswer(item: MailItem, ids: Set<string>, sends: Send[]): Match | null {
  const byId = sends.filter((s) => s.messageId && ids.has(bareId(s.messageId)))
  const byThread = sends.filter((s) => s.threadId && s.threadId === item.threadId)
  const answered = byId.length ? byId : byThread
  if (!answered.length) return null
  if (companiesConflict(byId, byThread)) return { link: 'review', basis: 'conflict', companyId: null, sendId: null }
  const exact = answered.find((s) => s.to === item.from)
  if (exact) return { link: 'linked', basis: byId.length ? 'reply_to' : 'thread', companyId: exact.companyId, sendId: exact.id }
  return { link: 'review', basis: 'colleague', companyId: answered[0]!.companyId, sendId: answered[0]!.id }
}

/** A message that answers no letter: its address, then its domain, may only bring it to the owner. */
function matchOfSender(from: string, sends: Send[], companies: Company[]): Match | null {
  const same = new Set(sends.filter((s) => s.to === from).map((s) => s.companyId))
  if (same.size) return { link: 'review', basis: 'address', companyId: same.size === 1 ? [...same][0]! : null, sendId: null }
  const domain = domainOf(from)
  if (sharedHost(domain)) return null
  const written = new Set(sends.map((s) => s.companyId))
  const near = companies.filter((c) => written.has(c.id) && [c.domain, ...c.otherDomains, ...sends.filter((s) => s.companyId === c.id).map((s) => domainOf(s.to))].some((d) => d && !sharedHost(d) && (domain === d || domain.endsWith(`.${d}`))))
  return near.length ? { link: 'review', basis: 'domain', companyId: near.length === 1 ? near[0]!.id : null, sendId: null } : null
}

/**
 * Which sent letter a message belongs to. The ids of the message it answers come first, then the provider's thread and the person; the same
 * subject, name, domain or address alone never link by themselves (they only bring the message to the owner). Null: it is not this campaign's.
 */
export function matchOf(item: MailItem, sends: Send[], companies: Company[], own: string[]): Match | null {
  if (own.includes(item.from)) return null
  const ids = new Set([bareId(item.inReplyTo), ...item.references.map(bareId)].filter(Boolean))
  const provider = sends.filter((s) => s.confirmedBy === 'provider')
  if (fromServer(item)) return matchOfReport(item, ids, provider)
  return matchOfAnswer(item, ids, provider) ?? matchOfSender(item.from, provider, companies)
}

/** One key of a message, so that reading it again never makes a second event: the provider's id, else its Message-ID. */
export const keyOf = (item: MailItem): string => item.gmailId ?? (bareId(item.messageId) || `${item.at}|${item.from}|${item.subject}`)
