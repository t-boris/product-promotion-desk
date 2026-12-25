// How the answers of the AI to a proposal and to a message are read: an answer that breaks a rule is corrected here or handed back once.
import {
  ASSISTANT_SCREENS, ASSISTANT_STEPS, CARD_LIMITS,
  type AssistantImprovement, type AssistantProposal, type AssistantStep, type AssistantTerm, type AssistantWhere, type StudyCard, type TaughtTerm
} from '../../shared/assistant'
import { STUDY_LIMITS } from '../../shared/research'
import { excludedBy, excludedPlace, PLACE_LIMITS } from '../../shared/search-places'
import type { Id } from '../../shared/types'
import { isRecord, plainText, type Parsed } from '../assist/kit'
import type { Fact } from './facts'
import { openSteps, type PendingCheck } from './prompts'
import { plain, repeats } from './words'

export const words = (raw: unknown, max: number): string => (typeof raw === 'string' ? plainText(raw, max) : '')
export const list = (raw: unknown): unknown[] => (Array.isArray(raw) ? raw : [])
const lines = (raw: unknown, count: number, max: number): string[] => [...new Set(list(raw).map((item) => words(item, max)).filter(Boolean))].slice(0, count)
const picksOf = (raw: unknown): string[] => lines(raw, 3, 120)
export const whereOf = (raw: unknown): AssistantWhere | null => (raw === 'none' ? 'none' : ASSISTANT_SCREENS.find((screen) => screen.id === raw)?.id ?? null)

/** A term the owner was already taught comes back as it was, unless it is due for repeating or its lesson was asked for again. */
function keptTerm(item: Record<string, unknown>, met: AssistantTerm | undefined): TaughtTerm | null {
  if (!met || met.state === 'repeat' || item.again === true) return null
  return { term: met.term, definition: met.definition, lesson: '', remembered: met.state === 'remembered' }
}

function readLesson(item: Record<string, unknown>, term: string, met: AssistantTerm | undefined): Parsed<TaughtTerm> {
  const lesson = words(item.lesson, 1800)
  const definition = words(item.definition, 300) || met?.definition || ''
  if (lesson.length < 80 || !definition) return { ok: false, error: `"${term}" needs a full explanation for the owner: give its "definition" and a full "lesson", or do not name it.` }
  return { ok: true, value: { term: met?.term ?? term, definition, lesson, remembered: false } }
}

/**
 * The terms of an answer as the owner gets them. The stage is the program's: a term never met or due for repeating needs its lesson, an explained one
 * comes back with the definition kept at its lesson, a remembered one with its name. `again`: the owner asked for the lesson, or failed a check.
 */
export function readTerms(raw: unknown, taught: AssistantTerm[], check: string | null = null): Parsed<TaughtTerm[]> {
  const byKey = new Map(taught.map((item) => [item.key, item]))
  const out: TaughtTerm[] = []
  let lessons = 0
  for (const item of list(raw).filter(isRecord).slice(0, 3)) {
    const term = words(item.term, 80)
    const key = plain(term)
    // The definition beside a check would answer it.
    if (!key || key === plain(check ?? '') || out.some((other) => plain(other.term) === key)) continue
    const met = byKey.get(key)
    const kept = keptTerm(item, met)
    if (kept) {
      out.push(kept)
      continue
    }
    const lesson = readLesson(item, term, met)
    if (!lesson.ok) return lesson
    if (lessons++ > 0) return { ok: false, error: 'Teach one concept at a time: give a lesson for only one.' }
    out.push(lesson.value)
  }
  return { ok: true, value: out }
}
/** The term a message checks, by the name it was taught under. The check is the one question of the message, whose `text` may not answer it. */
function readCheck(raw: unknown, question: string, text: string, taught: AssistantTerm[]): Parsed<string | null> {
  const key = plain(words(raw, 80))
  if (!key) return { ok: true, value: null }
  const due = taught.find((item) => item.key === key && item.due)
  if (!due) return { ok: false, error: '"check" must be empty or one of the concepts listed for it.' }
  if (!question) return { ok: false, error: 'A check needs its question.' }
  if (/[?？]/.test(text)) return { ok: false, error: 'With a check the text asks nothing else: the check is the only question. Leave the other question out.' }
  if (repeats(text, due.definition) || repeats(question, due.definition)) return { ok: false, error: `Do not say what "${due.term}" means in a message that checks it.` }
  return { ok: true, value: due.term }
}

export type ProposalAnswer = { nothing: true } | { nothing: false; terms: TaughtTerm[]; check: string | null; proposal: AssistantProposal; basedOn: string[]; improvement: AssistantImprovement | null }

/** The step an answer proposes and the facts it rests on. */
function readStep(raw: Record<string, unknown>, known: Set<string>, open: AssistantStep[]): Parsed<{ proposal: AssistantProposal; basedOn: string[] }> {
  const step = ASSISTANT_STEPS.find((item): item is AssistantStep => item === raw.step && item !== 'describe')
  const where = whereOf(raw.where)
  const proposal = { title: words(raw.title, 200), reason: words(raw.reason, 900), question: words(raw.question, 300), picks: picksOf(raw.picks) }
  const basedOn = [...new Set(list(raw.basedOn).filter((id): id is string => typeof id === 'string' && known.has(id)))].slice(0, 6)
  if (!step || !where) return { ok: false, error: '"step" and "where" must be from the lists given.' }
  if (!proposal.title || !proposal.reason || !proposal.question) return { ok: false, error: 'Give the title, the reason and one question.' }
  if (!basedOn.length) return { ok: false, error: '"basedOn" must name at least one fact by its id.' }
  if (!open.includes(step)) return { ok: false, error: `The owner put the step "${step}" aside. "step" must be one of: ${open.join(', ')}; or answer {"nothing":true}.` }
  return { ok: true, value: { proposal: { step, where, ...proposal }, basedOn } }
}

export function readProposal(facts: Fact[], setAside: { step: string; title: string }[], taught: AssistantTerm[], offered: AssistantImprovement[]): (raw: unknown) => Parsed<ProposalAnswer> {
  const known = new Set(facts.map((fact) => fact.id))
  const open = openSteps(setAside)
  return (raw) => {
    if (!isRecord(raw)) return { ok: false, error: 'Return one JSON object.' }
    if (raw.nothing === true) return { ok: true, value: { nothing: true } }
    const step = readStep(raw, known, open)
    if (!step.ok) return step
    const { proposal, basedOn } = step.value
    const check = readCheck(raw.check, proposal.question, `${proposal.title} ${proposal.reason}`, taught)
    if (!check.ok) return check
    const terms = readTerms(raw.terms, taught, check.value)
    if (!terms.ok) return terms
    const improvement = readImprovement(raw.improvement, offered, false)
    if (!improvement.ok) return improvement
    // A check is answered in the owner's own words: there is nothing to press.
    const shown = check.value ? { ...proposal, picks: [] } : proposal
    return { ok: true, value: { nothing: false, terms: terms.value, check: check.value, proposal: shown, basedOn, improvement: improvement.value } }
  }
}

function preferredOf(raw: unknown): StudyCard['preferred'] {
  return list(raw).flatMap((item) => {
    if (!isRecord(item)) return []
    const place = words(item.place, PLACE_LIMITS.place)
    return place ? [{ place, why: words(item.why, PLACE_LIMITS.why) }] : []
  }).slice(0, 6)
}

/** The card in plain words within its limits, before the excluded places are checked. */
function cardOf(raw: Record<string, unknown>): StudyCard {
  return {
    question: words(raw.question, STUDY_LIMITS.question),
    assumptions: lines(raw.assumptions, CARD_LIMITS.assumptions, 240),
    preferred: preferredOf(raw.preferred),
    excluded: [],
    condition: words(raw.condition, STUDY_LIMITS.context),
    audience: words(raw.audience, STUDY_LIMITS.context), geography: words(raw.geography, STUDY_LIMITS.context),
    language: words(raw.language, STUDY_LIMITS.context), period: words(raw.period, STUDY_LIMITS.context),
    phrases: lines(raw.phrases, 6, 200)
  }
}

/** Whether one of the places the card prefers is also one it excludes. */
const isExcluded = (place: string, excluded: string[]): boolean => {
  const address = excludedPlace(place)
  return address !== null && excludedBy(`https://${address}`, excluded) !== null
}

/** A card the application can turn into a study as it is; a problem names what to correct. */
export function readCard(raw: unknown): Parsed<StudyCard | null> {
  if (raw === null || raw === undefined) return { ok: true, value: null }
  if (!isRecord(raw)) return { ok: false, error: '"card" must be an object or null.' }
  const card = cardOf(raw)
  if (!card.question || !card.assumptions.length || !card.preferred.length || !card.condition) {
    return { ok: false, error: 'A card needs the question, at least one assumption, at least one preferred place and the condition.' }
  }
  const places = list(raw.excluded).map((item) => (typeof item === 'string' ? excludedPlace(item) : null))
  if (places.includes(null)) return { ok: false, error: '"excluded" may hold only addresses of sites, such as reddit.com, not words.' }
  card.excluded = [...new Set(places as string[])].slice(0, PLACE_LIMITS.places)
  const both = card.preferred.find((item) => isExcluded(item.place, card.excluded))
  if (both) return { ok: false, error: `"${both.place}" is both preferred and excluded. Keep only what the owner asked for.` }
  return { ok: true, value: card }
}

const improvementOf = (raw: Record<string, unknown>, basis: AssistantImprovement['basis']): AssistantImprovement => ({
  // Only the owner can have seen a failure.
  kind: raw.kind === 'broken' && basis === 'owner' ? 'broken' : 'missing', basis, title: words(raw.title, 160), where: whereOf(raw.where),
  problem: words(raw.problem, 1500), why: words(raw.why, 1000), proposal: words(raw.proposal, 2000), check: lines(raw.check, 5, 300)
})
const isWhole = ({ title, problem, why, proposal, check }: AssistantImprovement): boolean => Boolean(title && problem && why && proposal && check.length)
const sameImprovement = (one: AssistantImprovement, other: AssistantImprovement): boolean =>
  other.kind === one.kind && other.where === one.where && (repeats(one.title, other.title) || repeats(other.title, one.title))

/** A proposal to improve the application, whole or handed back. One already offered comes again only when the owner asks for it. */
export function readImprovement(raw: unknown, offered: AssistantImprovement[], conversation: boolean): Parsed<AssistantImprovement | null> {
  if (raw === null || raw === undefined) return { ok: true, value: null }
  if (!isRecord(raw)) return { ok: false, error: '"improvement" must be an object or null.' }
  const value = improvementOf(raw, conversation && raw.basis === 'owner' ? 'owner' : 'assistant')
  if (!isWhole(value)) return { ok: false, error: '"improvement" needs its title, problem, why, proposal and at least one check, or must be null.' }
  const askedAgain = conversation && raw.asked === true
  if (!askedAgain && offered.some((item) => sameImprovement(value, item))) return { ok: false, error: 'This "improvement" was already offered in the conversation: it must be null, and the text must not announce it.' }
  return { ok: true, value }
}

export interface ChatAnswer {
  terms: TaughtTerm[]
  /** Keys of the terms the owner says they know. */
  knows: string[]
  check: string | null
  checked: 'remembered' | 'forgotten' | null
  reply: string
  question: string
  picks: string[]
  where: AssistantWhere | null
  card: StudyCard | null
  improvement: AssistantImprovement | null
  remember: string[]
  used: Id[]
}

/** The reply with its paragraphs kept, each as plain words. */
const replyOf = (raw: unknown): string =>
  typeof raw === 'string' ? raw.split(/\n{2,}/).map((part) => plainText(part, 1500)).filter(Boolean).slice(0, 8).join('\n\n') : ''

/** How the owner did in the check their message answers; null when no check waited or the message is about something else. */
function outcomeOf(raw: unknown, pending: PendingCheck | null): ChatAnswer['checked'] {
  if (!pending) return null
  if (pending.forgot) return 'forgotten'
  return raw === 'remembered' || raw === 'forgotten' ? raw : null
}

/** The term the owner just forgot, when the answer does not teach it again; null when nothing is owed. */
function untaughtAgain(checked: ChatAnswer['checked'], pending: PendingCheck | null, terms: TaughtTerm[]): string | null {
  if (!pending || checked !== 'forgotten') return null
  return terms.some((item) => item.lesson && plain(item.term) === plain(pending.term)) ? null : pending.term
}

const knownTerms = (raw: unknown, taught: AssistantTerm[]): string[] => lines(raw, 10, 80).map(plain).filter((key) => taught.some((item) => item.key === key))

const usedMemories = (raw: unknown, memoryIds: Set<Id>): Id[] =>
  list(raw).flatMap((id) => (typeof id === 'string' ? [id.replace(/^memory\./, '')] : [])).filter((id) => memoryIds.has(id))

export function readChat(memoryIds: Set<Id>, taught: AssistantTerm[], pending: PendingCheck | null, offered: AssistantImprovement[]): (raw: unknown) => Parsed<ChatAnswer> {
  return (raw) => {
    if (!isRecord(raw)) return { ok: false, error: 'Return one JSON object.' }
    const reply = replyOf(raw.reply)
    if (!reply) return { ok: false, error: '"reply" is empty.' }
    const card = readCard(raw.card)
    if (!card.ok) return card
    const improvement = readImprovement(raw.improvement, offered, true)
    if (!improvement.ok) return improvement
    const check = readCheck(raw.check, words(raw.question, 300), reply, taught)
    if (!check.ok) return check
    const terms = readTerms(raw.terms, taught, check.value)
    if (!terms.ok) return terms
    const checked = outcomeOf(raw.checked, pending)
    const owed = untaughtAgain(checked, pending, terms.value)
    if (owed !== null) return { ok: false, error: `The owner forgot "${owed}": return it in "terms" with "again" true, its definition and a full lesson.` }
    return { ok: true, value: {
      check: check.value, checked, terms: terms.value, knows: knownTerms(raw.knows, taught),
      reply, question: words(raw.question, 300), picks: check.value ? [] : picksOf(raw.picks), where: whereOf(raw.where), card: card.value, improvement: improvement.value, remember: lines(raw.remember, 5, 400),
      used: usedMemories(raw.used, memoryIds)
    } }
  }
}
