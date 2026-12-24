// Reading of the campaign's mail by local rules (REQ-034): which sent letter a message belongs to, what kind it is and what it seems to say.
// Pure functions over a message in memory. The text of a message is data: nothing in it is followed, opened or handed to a model.
import type { Company, HumanLabel, LinkBasis, MailKind, Send } from '../../shared/outreach'
import type { Id } from '../../shared/types'
import type { MailItem } from './mail-port'

/** Mail hosts that many unrelated people share: such a domain never says which company somebody works for. */
const SHARED_HOSTS = new Set(['gmail.com', 'googlemail.com', 'outlook.com', 'hotmail.com', 'live.com', 'msn.com', 'yahoo.com', 'icloud.com', 'me.com', 'mac.com', 'aol.com', 'proton.me', 'protonmail.com', 'gmx.com', 'gmx.net', 'mail.com', 'zoho.com', 'yandex.ru', 'yandex.com', 'mail.ru', 'fastmail.com', 'comcast.net', 'att.net', 'verizon.net'])
export const domainOf = (address: string): string => address.slice(address.lastIndexOf('@') + 1).trim().toLowerCase()
export const sharedHost = (domain: string): boolean => SHARED_HOSTS.has(domain.toLowerCase())
export const plainDomain = (raw: string): string => raw.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').split(/[/?#]/)[0]!.replace(/\.$/, '')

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

export function kindOf(item: MailItem): { kind: MailKind; returnAt: string | null } {
  const text = item.text
  const auto = item.headers['auto-submitted'] ?? ''
  if (fromServer(item)) {
    if (/^\s*action:\s*delayed/im.test(text) || /\bdelay(?:ed)?\b|will (?:keep|continue) trying|temporar(?:y|ily)|доставка задерж/i.test(`${item.subject}\n${text}`) && !/^\s*action:\s*failed/im.test(text)) return { kind: 'delayed', returnAt: null }
    if (/^\s*action:\s*failed/im.test(text) || /\b5\.\d{1,3}\.\d{1,3}\b|\b55\d\b|address not found|undeliver|delivery (?:has )?failed|could(?:n't| not) be delivered|не (?:был[оа]? )?доставлен/i.test(`${item.subject}\n${text}`)) return { kind: 'bounced', returnAt: null }
    return { kind: 'unknown', returnAt: null }
  }
  const words = `${item.subject}\n${ownWords(text)}`
  const away = /out of (?:the )?office|on (?:vacation|holiday|annual leave|parental leave|leave)|away from (?:the )?office|currently away|will be back|i am away|i'm away|нет на месте|в отпуске|отсутству/i.test(words)
  // A subject that opens with it is written by the mailbox, not by a person who answers.
  const said = /^(?:automatic reply|auto(?:matic)?[- ]?(?:reply|response)|out of (?:the )?office|away from (?:the )?office|автоответ|автоматический ответ|(?:я )?(?:вне офиса|нет на месте|в отпуске))/i.test(item.subject.trim())
  const machine = (auto !== '' && auto !== 'no') || 'x-autoreply' in item.headers || 'x-autorespond' in item.headers || /auto[_-]?reply/i.test(item.headers['precedence'] ?? '') || 'x-auto-response-suppress' in item.headers && away
  if (machine || said) return away ? { kind: 'away', returnAt: returnDate(words, item.at) } : { kind: 'auto', returnAt: null }
  // Without the mark of a program an "I am away" may be written by a person: it is not counted as an automatic reply.
  if (!ownWords(text) && !item.subject.trim()) return { kind: 'unknown', returnAt: null }
  return { kind: 'human', returnAt: null }
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
const RU_MONTHS = ['январ', 'феврал', 'март', 'апрел', 'ма', 'июн', 'июл', 'август', 'сентябр', 'октябр', 'ноябр', 'декабр']
/** The day somebody says they are back, as YYYY-MM-DD; null when no day is said in words that can be read for sure. */
export function returnDate(words: string, receivedAt: string): string | null {
  const near = /(?:until|till|back(?: in the office)?(?: on)?|return(?:ing)?(?: on| to the office on)?|through|до|вернусь|вернётся)\s+(?:on\s+)?(?:mon|tues|wednes|thurs|fri|satur|sun)?(?:day)?,?\s*(.{0,30})/gi
  const received = new Date(receivedAt)
  for (const match of words.matchAll(near)) {
    const at = match[1]!.toLowerCase()
    const iso = /^(\d{4})-(\d\d)-(\d\d)/.exec(at)
    if (iso) return iso[0]
    let month = -1, day = 0, year: string | undefined
    const mdy = /^([a-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(\d{4}))?/.exec(at)
    const dmy = /^(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?([a-zа-яё]{2,9})\.?(?:,?\s+(\d{4}))?/.exec(at)
    if (mdy) { month = MONTHS.indexOf(mdy[1]!.slice(0, 3)); day = Number(mdy[2]); year = mdy[3] }
    else if (dmy) { month = MONTHS.indexOf(dmy[2]!.slice(0, 3)); if (month < 0) month = RU_MONTHS.findIndex((m) => dmy[2]!.startsWith(m)); day = Number(dmy[1]); year = dmy[3] }
    if (month < 0 || day < 1 || day > 31) continue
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

/**
 * Which sent letter a message belongs to. The ids of the message it answers come first, then the provider's thread and the person; the same
 * subject, name, domain or address alone never link by themselves (they only bring the message to the owner). Null: it is not this campaign's.
 */
export function matchOf(item: MailItem, sends: Send[], companies: Company[], own: string[]): Match | null {
  if (own.includes(item.from)) return null
  const ids = new Set([bareId(item.inReplyTo), ...item.references.map(bareId)].filter(Boolean))
  const provider = sends.filter((s) => s.confirmedBy === 'provider')
  if (fromServer(item)) {
    const text = item.text.toLowerCase()
    const named = provider.filter((s) => (s.messageId && (ids.has(bareId(s.messageId)) || text.includes(bareId(s.messageId)))) || (s.threadId && s.threadId === item.threadId))
    const failed = /final-recipient:\s*(?:rfc822;)?\s*<?([^\s<>;]+@[^\s<>;]+)>?/i.exec(item.text)?.[1]?.toLowerCase() ?? null
    const exact = named.filter((s) => (failed ? failed === s.to : text.includes(s.to)))
    if (exact.length) return { link: 'linked', basis: 'report', companyId: exact[0]!.companyId, sendId: exact[0]!.id }
    const about = provider.filter((s) => failed === s.to || text.includes(s.to))
    const guess = named[0] ?? about[0]
    return guess ? { link: 'review', basis: named.length ? 'conflict' : 'address', companyId: guess.companyId, sendId: guess.id } : null
  }
  const byId = provider.filter((s) => s.messageId && ids.has(bareId(s.messageId)))
  const byThread = provider.filter((s) => s.threadId && s.threadId === item.threadId)
  const answered = byId.length ? byId : byThread
  if (answered.length) {
    const companiesOf = new Set(answered.map((s) => s.companyId))
    // Two letters to different companies in one thread, or ids and thread that name different companies: the owner decides.
    if (companiesOf.size > 1 || (byId.length && byThread.length && !byThread.some((s) => companiesOf.has(s.companyId)))) return { link: 'review', basis: 'conflict', companyId: null, sendId: null }
    const exact = answered.find((s) => s.to === item.from)
    if (exact) return { link: 'linked', basis: byId.length ? 'reply_to' : 'thread', companyId: exact.companyId, sendId: exact.id }
    return { link: 'review', basis: 'colleague', companyId: answered[0]!.companyId, sendId: answered[0]!.id }
  }
  const same = provider.filter((s) => s.to === item.from)
  if (same.length) return { link: 'review', basis: 'address', companyId: new Set(same.map((s) => s.companyId)).size === 1 ? same[0]!.companyId : null, sendId: null }
  const domain = domainOf(item.from)
  if (sharedHost(domain)) return null
  const written = new Set(provider.map((s) => s.companyId))
  const near = companies.filter((c) => written.has(c.id) && [c.domain, ...c.otherDomains, ...provider.filter((s) => s.companyId === c.id).map((s) => domainOf(s.to))].some((d) => d && !sharedHost(d) && (domain === d || domain.endsWith(`.${d}`))))
  return near.length ? { link: 'review', basis: 'domain', companyId: near.length === 1 ? near[0]!.id : null, sendId: null } : null
}

/** One key of a message, so that reading it again never makes a second event: the provider's id, else its Message-ID. */
export const keyOf = (item: MailItem): string => item.gmailId ?? (bareId(item.messageId) || `${item.at}|${item.from}|${item.subject}`)
