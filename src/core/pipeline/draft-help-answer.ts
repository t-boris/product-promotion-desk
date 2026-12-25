// The answer of the AI that writes or improves a draft (draft-help.ts), read strictly: whatever fails is handed back to the engine once as
// problems to fix. The pages the writer used come back as `sources`, read strictly too (draft-sources.ts), for the owner to see; they are never
// put into the text.
//
// The text keeps its markdown and its links (a post on a forum is written in markdown): only control characters are removed.
// An answer that is too long is not cut (a cut text can lose its last fact): it is sent back to be shortened.

import type { DraftHelpResult } from '../../shared/types'
import { holdsCredential, isRecord, type Parsed } from '../assist/kit'
import { collapseWhitespace } from '../passports/text'
import { aiTextProblems, cleanDraft, forChecks, type AiTextCheck } from './ai-text-checks'
import { isWriting, searchesFor, type DraftHelpInput, type DraftKind } from './draft-help-prompt'
import { MAX_POST_CHARS, MAX_REPLY_CHARS, MAX_TITLE_CHARS } from './draft-prompt'
import { readSources } from './draft-sources'
import { readProposedMedia, type ProposedMedia } from './media-proposal'
import { linksIn } from './safety'

/** What the writer hands over: the asked parts, and with `proposeIn` the suggestion of a picture or a video, not kept yet. */
export type DraftAnswer = Omit<DraftHelpResult, 'suggestion'> & { proposed?: ProposedMedia }

function readTitle(raw: unknown): Parsed<string> {
  if (typeof raw !== 'string') return { ok: false, error: '"title" must be a string' }
  const title = collapseWhitespace(cleanDraft(raw))
  if (!title) return { ok: false, error: '"title" is empty' }
  if (title.length > MAX_TITLE_CHARS) return { ok: false, error: `"title" is longer than ${MAX_TITLE_CHARS} characters; shorten it` }
  return { ok: true, value: title }
}

function readText(raw: unknown, kind: DraftKind): Parsed<string> {
  if (typeof raw !== 'string') return { ok: false, error: '"text" must be a string' }
  const text = cleanDraft(raw)
  if (!text) return { ok: false, error: '"text" is empty' }
  const max = kind === 'reply' ? MAX_REPLY_CHARS : MAX_POST_CHARS
  if (text.length > max) return { ok: false, error: `"text" is longer than ${max} characters; shorten it` }
  // The draft is shown to the AI with labels; an answer that repeats one has put the title (or a label) into the body.
  if (/^\s*(?:title|text)\s*:/i.test(text)) return { ok: false, error: '"text" starts with a "Title:" or "Text:" label; the title is its own field, so write the body only' }
  return { ok: true, value: text }
}

/** The parts that were asked for: the title, the text, or both for a whole post. */
function readParts(raw: Record<string, unknown>, { field, subject }: DraftHelpInput): Parsed<Pick<DraftAnswer, 'title' | 'text'>> {
  const parts: Pick<DraftAnswer, 'title' | 'text'> = {}
  if (field === 'title' || field === 'post') {
    const title = readTitle(raw.title)
    if (!title.ok) return title
    parts.title = title.value
  }
  if (field === 'text' || field === 'post') {
    const text = readText(raw.text, subject.kind)
    if (!text.ok) return text
    parts.text = text.value
  }
  return { ok: true, value: parts }
}

/** The parts as the checks read them, without invisible characters; the draft handed over is the text as the AI wrote it. */
const asChecked = (parts: Pick<DraftAnswer, 'title' | 'text'>): Pick<AiTextCheck, 'title' | 'text'> => ({
  title: parts.title === undefined ? null : forChecks(parts.title),
  text: forChecks(parts.text ?? '')
})

const claimIdsIn = (raw: unknown): string[] => (Array.isArray(raw) ? raw.filter((id): id is string => typeof id === 'string') : [])

/** What the safety checks have against the answer. Only what the AI wrote is judged; the owner's own text beside it is not the AI's doing. */
function safetyProblems(input: DraftHelpInput, written: Pick<AiTextCheck, 'title' | 'text' | 'usedClaimIds' | 'statesProductFacts'>, hasSources: boolean): string[] {
  const { subject, field } = input
  const ownerText = `${input.form.title}\n${input.form.text}`
  const problems = aiTextProblems({
    ...written,
    ownerText,
    product: subject.product,
    approved: subject.approved,
    prohibited: subject.prohibited,
    // A post written from nothing stands on approved facts, as the AI's own posts do, or on pages it found; any other text that states facts the owner's
    // draft does not state must cite them.
    mustCite: subject.kind === 'post' && isWriting(input) && field !== 'title' && !hasSources
  })
  // A reply carries no link the owner did not put there, whatever the address: the prompt says so, and this is what holds when the AI does not listen.
  if (subject.kind === 'reply') {
    const ownerHosts = new Set(linksIn(ownerText).hosts)
    const added = linksIn(written.text).hosts.filter((host) => !ownerHosts.has(host))
    if (added.length > 0) problems.push('a reply must not add a link the owner did not write; write it without the link')
  }
  return problems
}

/**
 * The answer, checked the way an AI draft is checked. Whatever fails is handed back to the engine once as problems to fix.
 * Only what the AI wrote is checked for facts and links (the owner's own text beside it is not the AI's doing).
 */
export function readDraftAnswer(raw: unknown, input: DraftHelpInput): Parsed<DraftAnswer> {
  if (!isRecord(raw)) return { ok: false, error: 'the answer must be a JSON object' }
  const parts = readParts(raw, input)
  if (!parts.ok) return parts
  const read = asChecked(parts.value)
  if (holdsCredential([read.title ?? '', read.text].join('\n'))) return { ok: false, error: 'the text holds a credential; write it without one' }

  // The AI says whether the text states facts about the product that the owner's draft does not state (the same trust as the category of an AI
  // reply). Whether the field was empty or not decides nothing: a one-word draft is not a licence to add facts.
  const { statesProductFacts } = raw
  if (typeof statesProductFacts !== 'boolean') return { ok: false, error: '"statesProductFacts" must be true or false' }
  // The pages the text was built on, when the model searched: only real public https pages with a fact survive (a source is shown, never trusted).
  const sources = searchesFor(input) ? readSources(raw.sources) : []
  const problems = safetyProblems(input, { ...read, usedClaimIds: claimIdsIn(raw.usedClaimIds), statesProductFacts }, sources.length > 0)
  if (problems.length > 0) return { ok: false, error: `The text was blocked by the safety checks: ${problems.join('; ')}` }

  const answer: DraftAnswer = parts.value
  if (sources.length > 0) answer.sources = sources
  return input.proposeIn ? withProposedMedia(answer, raw.media) : { ok: true, value: answer }
}

function withProposedMedia(answer: DraftAnswer, media: unknown): Parsed<DraftAnswer> {
  const proposed = readProposedMedia(media)
  return typeof proposed === 'string' ? { ok: false, error: proposed } : { ok: true, value: { ...answer, proposed } }
}
