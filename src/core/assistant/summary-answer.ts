// How the summary of an ended search is read. The rule of evidence is the program's: what the AI claims beyond its stories is moved, corrected or
// handed back once.
import type { AssistantImprovement, AssistantWhere, StudyCard, SummaryNext, TaughtTerm } from '../../shared/assistant'
import { MIN_DECISIVE_STORIES } from '../../shared/research'
import type { Id } from '../../shared/types'
import { isRecord, type Parsed } from '../assist/kit'
import { list, readCard, readImprovement, readTerms, whereOf, words } from './answers'
import type { SummaryInput } from './prompts'
import { countsIn, numbersIn } from './words'

export interface SummaryAnswer {
  terms: TaughtTerm[]
  learned: { text: string; stories: Id[] }[]
  early: { text: string; stories: Id[] }[]
  judgement: { value: 'met' | 'not_met' | 'too_early'; text: string; stories: Id[] } | null
  recommendation: string
  reason: string
  next: SummaryNext
  where: AssistantWhere
  card: StudyCard | null
  improvement: AssistantImprovement | null
}

type Point = SummaryAnswer['learned'][number]
type Said = Pick<SummaryAnswer, 'learned' | 'early' | 'recommendation' | 'reason'>
/** The stories by the ids the AI was given for them: "S1" is the first one. */
type StoryIds = Map<string, Id>

const citedStories = (raw: unknown, byId: StoryIds): Id[] => [...new Set(list(raw).flatMap((id) => (typeof id === 'string' ? byId.get(id) ?? [] : [])))]

/** What was learned and what it is too early to believe, with the recommendation and its reason. */
function readSaid(raw: Record<string, unknown>, assumptions: SummaryInput['assumptions'], byId: StoryIds): Parsed<Said> {
  const undecided = (number: unknown): boolean => {
    const state = typeof number === 'number' ? assumptions[number - 1]?.state : undefined
    return state === 'no_data' || state === 'insufficient'
  }
  const point = (item: unknown): (Point & { weak: boolean })[] => {
    if (!isRecord(item)) return []
    const text = words(item.text, 500)
    return text ? [{ text, stories: citedStories(item.stories, byId), weak: undecided(item.assumption) }] : []
  }
  const claimed = list(raw.learned).flatMap(point).slice(0, 6)
  // The rule of evidence is the program's: a point below the minimum of stories, or about an undecided assumption, is not learned.
  const holds = (item: Point & { weak: boolean }): boolean => item.stories.length >= MIN_DECISIVE_STORIES && !item.weak
  const bare = ({ text, stories }: Point): Point => ({ text, stories })
  const learned = claimed.filter(holds).map(bare)
  const early = [...claimed.filter((item) => !holds(item)), ...list(raw.early).flatMap(point)].slice(0, 6).map(bare)
  const recommendation = words(raw.recommendation, 400)
  const reason = words(raw.reason, 700)
  if (!recommendation || !reason) return { ok: false, error: 'Give the recommendation and its reason.' }
  if (!learned.length && !early.length) return { ok: false, error: 'Say what was learned or what it is too early to believe.' }
  return { ok: true, value: { learned, early, recommendation, reason } }
}

type Judgement = NonNullable<SummaryAnswer['judgement']>

/** The rule of evidence for a verdict. Below the minimum of stories the program judges, and its own sentence stands for the AI's reason. */
function weighed(judgement: Judgement, total: number): Parsed<Judgement> {
  const { value, stories } = judgement
  if (value === 'too_early') return { ok: true, value: judgement }
  const tooEarly: Parsed<Judgement> = { ok: true, value: { value: 'too_early', text: '', stories } }
  if (total < MIN_DECISIVE_STORIES) return tooEarly
  if (!stories.length) return { ok: false, error: 'A judgement of "met" or "not_met" must name the stories it rests on.' }
  // "Met" is a verdict of its own and needs the minimum of stories behind it; "not met" may rest on the few there are of a studied sample.
  if (value === 'met' && stories.length < MIN_DECISIVE_STORIES) return tooEarly
  return { ok: true, value: judgement }
}

/** Whether the owner's condition is met, when they named one. */
function readJudgement(raw: unknown, input: SummaryInput, byId: StoryIds): Parsed<SummaryAnswer['judgement']> {
  if (!input.condition) return { ok: true, value: null }
  const given = isRecord(raw) ? raw : {}
  const value = (['met', 'not_met', 'too_early'] as const).find((item) => item === given.value)
  const text = words(given.text ?? given.why ?? given.basis, 600)
  if (!value || !text) return { ok: false, error: '"judgement" must be {"value":"met" or "not_met" or "too_early","text":"why","stories":["S1"]}.' }
  return weighed({ value, text, stories: citedStories(given.stories, byId) }, input.total)
}

const pointTexts = ({ learned, early }: Said): string[] => [...learned, ...early].map((item) => item.text)

/**
 * A count in the AI's words could contradict the Research screen, so it is handed back. A recommendation may say in words how many to ask;
 * a judgement may repeat a number of the owner's condition or the number of stories it names.
 */
function countedText(said: Said, judgement: SummaryAnswer['judgement'], condition: string): string | undefined {
  const counted = [...pointTexts(said), said.reason].find((text) => countsIn(text).length > 0)
  if (counted) return counted
  if (/\d/.test(said.recommendation) && countsIn(said.recommendation).length) return said.recommendation
  if (!judgement) return undefined
  const allowed = [...numbersIn(condition), judgement.stories.length]
  return countsIn(judgement.text).some((count) => !allowed.includes(count)) ? judgement.text : undefined
}

/** The ids are between the program and the AI: the owner sees the stories behind a point, never "S6". */
const labelledText = (said: Said, judgement: SummaryAnswer['judgement'], byId: StoryIds): string | undefined =>
  [...pointTexts(said), said.reason, said.recommendation, judgement?.text ?? ''].find((text) => (text.match(/\bS\d+\b/g) ?? []).some((id) => byId.has(id)))

/** The next step; a new study comes with its card, and only a step outside research names a screen. */
function readNext(raw: Record<string, unknown>): Parsed<Pick<SummaryAnswer, 'next' | 'where' | 'card'>> {
  const next = (['customers', 'more', 'decision', 'study', 'outside'] as const).find((item) => item === raw.next)
  if (!next) return { ok: false, error: '"next" must be from the list given.' }
  const card = readCard(next === 'study' ? raw.card : null)
  if (!card.ok) return card
  if (next === 'study' && !card.value) return { ok: false, error: 'A new study as the next step needs its card.' }
  return { ok: true, value: { next, where: next === 'outside' ? whereOf(raw.where) ?? 'none' : 'research', card: card.value } }
}

export function readSummary(input: SummaryInput): (raw: unknown) => Parsed<SummaryAnswer> {
  const byId: StoryIds = new Map(input.stories.map((story, index) => [`S${index + 1}`, story.id]))
  return (raw) => {
    if (!isRecord(raw)) return { ok: false, error: 'Return one JSON object.' }
    const said = readSaid(raw, input.assumptions, byId)
    if (!said.ok) return said
    const judgement = readJudgement(raw.judgement, input, byId)
    if (!judgement.ok) return judgement
    const counted = countedText(said.value, judgement.value, input.condition)
    if (counted) return { ok: false, error: `Leave counts out: "${counted.slice(0, 160)}".` }
    const labelled = labelledText(said.value, judgement.value, byId)
    if (labelled) return { ok: false, error: `The owner does not know the ids of the stories. Say it without them: "${labelled.slice(0, 160)}".` }
    const next = readNext(raw)
    if (!next.ok) return next
    const terms = readTerms(raw.terms, input.terms)
    if (!terms.ok) return terms
    const improvement = readImprovement(raw.improvement, input.offered, false)
    if (!improvement.ok) return improvement
    return { ok: true, value: { terms: terms.value, improvement: improvement.value, ...said.value, judgement: judgement.value, ...next.value } }
  }
}
