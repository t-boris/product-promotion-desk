// AI help: what to do on one connected channel (DEC-013): steps, formats, what the owner prepares, what to watch out for. Advice only.

import type { ActiveStrategyBrief } from '../../shared/promotion-strategies'
import type { ChannelPlan, ChannelPlanStep, PassportSection, PlanFormat, PlatformInfo } from '../../shared/types'
import type { AiEngine, AiRunOptions, AiTask } from '../ports'
import { askWithRepair, isRecord, languageRule, oneLine, plainText, productBlock, unsafe, type Parsed } from '../assist/kit'
import { SUGGEST_TIMEOUT_MS } from './ai-help-rules'

export interface PlanInput {
  product: { name: string; websiteUrl: string | null; description: string | null }
  claims: { section: PassportSection; text: string }[]
  goals: { targetAction: string; successMetrics: string[]; notes: string }[]
  platform: PlatformInfo
  channel: { target: string; url: string }
  /** Roles of this product's logins on the platform: the voices that may write here. */
  roles: { name: string; voice: string }[]
  /** What the application has actually seen for this channel: ability and its state, nothing from the site itself. */
  abilities: { key: string; status: string }[]
  /** The languages the owner chose for the channel: the plan is written in the first (English when none). */
  languages: string[]
  /** Active promotion strategy chosen for this product (DEC-101). */
  strategy?: ActiveStrategyBrief | null
}

/** The plan as the AI wrote it, checked; the service adds the time and the engine. */
export type PlanDraft = Pick<ChannelPlan, 'summary' | 'steps' | 'watchOut'>

const MAX_PLAN_STEPS = 8
const MAX_WATCH_OUT = 6
const MAX_SUMMARY = 400
const MAX_STEP_TITLE = 80
const MAX_STEP_DETAIL = 400
const MAX_STEP_PREPARE = 200
const MAX_STEP_FREQUENCY = 80
const MAX_WATCH = 200
const PLAN_FORMATS: PlanFormat[] = ['text', 'image', 'video', 'link', 'other']
/** What a step can be for the content mix (DEC-033); anything else is not a kind of post the application prepares. */
const PLAN_KINDS = ['replies', 'product_post', 'own_update', 'showcase', 'personal_post'] as const

const PLAN_SYSTEM = [
  'You help a product owner decide what to do on one online channel where the owner promotes their own product.',
  'The product data below is the owner\'s own approved information.',
  'You cannot browse, run code or use tools. Do not ask questions.',
  'Reply with a single JSON object and nothing else.'
].join(' ')

/** The rules the plan is written by: what a step is, what it may say, and what is never advised. */
function planRules(languages: string[]): string[] {
  return [
    `- At most ${MAX_PLAN_STEPS} steps, most important first. Each step is one concrete thing: what to publish or do, in plain words.`,
    `- "format" is one of ${PLAN_FORMATS.join(', ')}. Use only formats a post on this platform can contain ("other" is for things that are not a post, such as reading the rules or answering comments).`,
    '- "youPrepare" says what the owner must make or gather first (a photo, a short video, a text), or null when nothing. The application does not create images or video; the owner brings them.',
    '- "frequency" is a short rhythm such as "once a week", or null.',
    `- "kind" says what the step is for the content mix: ${PLAN_KINDS.join(', ')}, or null for anything else. product_post is a post about what the product does, from the approved facts; own_update is the login's own news ("I did this"), which the owner tells the application in a note; showcase shows one concrete thing the product does; personal_post is a natural non-promotional post from a personal profile's own voice (no product mention, no links — recommended once every 7 to 14 days for personal human profiles); replies is answering comments. The application only prepares drafts of the four kinds of post, for the owner to read and approve.`,
    '- "everyDays" is how often the step repeats, as a whole number of days from 1 to 90, or null when it has no rhythm.',
    '- Be honest: anything that mentions the product comes from someone connected with it and says so. No fake accounts, no pretending to be an independent customer, no bought followers, likes or reviews, no mass messages, no dodging the platform\'s limits or checks.',
    '- Do not promise results. Do not include passwords, keys or other credentials. Do not tell the owner to automate posting or replying.',
    `- "watchOut" has at most ${MAX_WATCH_OUT} short points on rules, limits and risks of this platform that the owner should check first.`,
    `- "summary" is one or two plain sentences (at most ${MAX_SUMMARY} characters) on the idea of the plan.`,
    languageRule(languages, 'the whole plan ("summary", the steps and "watchOut")')
  ]
}

function planPrompt(input: PlanInput): AiTask {
  const goals = input.goals.slice(0, 20).map((g) => `- ${oneLine(g.targetAction, 200)}${g.successMetrics.length > 0 ? ` (judged by: ${oneLine(g.successMetrics.join(', '), 200)})` : ''}`)
  const roles = input.roles.slice(0, 8).map((r) => `- ${oneLine(r.name, 60)}: ${oneLine(r.voice, 280)}`)
  const abilities = input.abilities.slice(0, 20).map((a) => `- ${oneLine(a.key, 40)}: ${oneLine(a.status, 40)}`)
  const accepts = input.platform.accepts ? input.platform.accepts.join(', ') : 'not known'
  return {
    label: 'channels.plan',
    system: PLAN_SYSTEM,
    timeoutMs: SUGGEST_TIMEOUT_MS,
    prompt: [
      productBlock(input.product, input.claims),
      '',
      'Promotion goals of the product (the owner\'s own):',
      goals.length > 0 ? goals.join('\n') : '(none set yet)',
      '',
      `Channel: ${oneLine(input.platform.label, 60)}, address ${oneLine(input.channel.url, 200)}`,
      `A post on this platform can contain: ${accepts}.`,
      input.platform.note ? `Known about the platform: ${oneLine(input.platform.note, 300)}` : '',
      '',
      'Voices (roles) of the logins that may write on this platform:',
      roles.length > 0 ? roles.join('\n') : '(no role set: the login writes in the channel\'s own reply style)',
      '',
      'What the application has actually seen of this channel so far (state per ability):',
      abilities.length > 0 ? abilities.join('\n') : '(not assessed yet)',
      '',
      ...(input.strategy
        ? [
            `Active promotion strategy: ${oneLine(input.strategy.name, 80)}. Core asset: ${oneLine(input.strategy.coreAsset, 200)}. Guidance: ${oneLine(input.strategy.postingGuidance, 260)}`,
            ''
          ]
        : []),
      'Write a plan for what the owner should do on THIS channel to move toward the goals above.',
      'Rules:',
      ...planRules(input.languages),
      '',
      'Answer with JSON of exactly this shape:',
      '{"summary":"...","steps":[{"title":"...","detail":"...","format":"video","youPrepare":"a 30 second video","frequency":"once a week","kind":"own_update","everyDays":7}],"watchOut":["..."]}'
    ]
      .filter((line, index, all) => line !== '' || all[index - 1] !== '')
      .join('\n')
  }
}

// Advice that amounts to faking or forcing engagement is dropped whatever the engine answered.
const FAKE_ENGAGEMENT =
  /\b(?:buy|purchase|pay\s+for)\s+(?:followers|likes|views|comments|reviews|subscribers)\b|\bfake\s+(?:accounts?|reviews?|followers|engagement|profiles?)\b|\bsock\s?puppets?\b|\b(?:bypass|evade|circumvent|get\s+around)\b|\bcaptchas?\b|\bbots?\b/i

const textOrNull = (value: unknown, max: number): string | null => {
  if (typeof value !== 'string') return null
  const text = plainText(value, max)
  return text === '' ? null : text
}

/** The format of a step, "other" when the answer names none; null when it is not a format, or not one a post on this platform can hold. */
function readFormat(raw: unknown, accepts: PlatformInfo['accepts']): PlanFormat | null {
  const format = typeof raw === 'string' ? (raw.trim().toLowerCase() as PlanFormat) : 'other'
  if (!PLAN_FORMATS.includes(format)) return null
  // A step must fit what a post here can hold: no plain text post on a platform that takes only photos and video.
  return format !== 'other' && accepts && !accepts.includes(format) ? null : format
}

// The kind and the rhythm are lenient on purpose: a step is not lost for a kind it does not know, it just is not one the mix uses.
function readKind(raw: unknown): (typeof PLAN_KINDS)[number] | null {
  if (typeof raw !== 'string') return null
  const kind = raw.trim().toLowerCase()
  return PLAN_KINDS.find((known) => known === kind) ?? null
}

const readEveryDays = (raw: unknown): number | null => (typeof raw === 'number' && Number.isInteger(raw) && raw >= 1 && raw <= 90 ? raw : null)

const badAdvice = (text: string): boolean => unsafe(text) || FAKE_ENGAGEMENT.test(text)

/** One step of the answer, cleaned; null when it is incomplete, does not fit the platform or gives advice that is never shown. */
function readStep(item: unknown, accepts: PlatformInfo['accepts']): ChannelPlanStep | null {
  if (!isRecord(item)) return null
  const title = textOrNull(item.title, MAX_STEP_TITLE)
  const detail = textOrNull(item.detail, MAX_STEP_DETAIL)
  const format = readFormat(item.format, accepts)
  if (!title || !detail || !format) return null
  const youPrepare = textOrNull(item.youPrepare, MAX_STEP_PREPARE)
  const frequency = textOrNull(item.frequency, MAX_STEP_FREQUENCY)
  if ([title, detail, youPrepare ?? '', frequency ?? ''].some(badAdvice)) return null
  return { title, detail, format, youPrepare, frequency, kind: readKind(item.kind), everyDays: readEveryDays(item.everyDays) }
}

/** The usable steps of the answer. A single bad step is dropped; only a wrong overall shape or an empty result asks the engine to try again. */
function readSteps(raw: unknown[], accepts: PlatformInfo['accepts']): ChannelPlanStep[] {
  const steps: ChannelPlanStep[] = []
  for (const item of raw) {
    if (steps.length >= MAX_PLAN_STEPS) break
    const step = readStep(item, accepts)
    if (step) steps.push(step)
  }
  return steps
}

function readWatchOut(raw: unknown): string[] {
  return (Array.isArray(raw) ? raw : [])
    .map((point) => textOrNull(point, MAX_WATCH))
    .filter((point): point is string => point !== null && !unsafe(point))
    .slice(0, MAX_WATCH_OUT)
}

function readPlan(raw: unknown, input: PlanInput): Parsed<PlanDraft> {
  if (!isRecord(raw)) return { ok: false, error: 'the answer must be a JSON object' }
  if (!Array.isArray(raw.steps)) return { ok: false, error: '"steps" must be an array' }
  const steps = readSteps(raw.steps, input.platform.accepts)
  if (steps.length === 0) return { ok: false, error: 'the plan has no usable step: each needs a title, a detail and a format this platform accepts, and no unsafe advice' }
  const summary = textOrNull(raw.summary, MAX_SUMMARY)
  if (!summary || badAdvice(summary)) return { ok: false, error: '"summary" must be one or two plain sentences' }
  return { ok: true, value: { summary, steps, watchOut: readWatchOut(raw.watchOut) } }
}

/**
 * Asks the engine what to do on one channel. Advice only: nothing is done, connected or published here. Rejects with AiError:
 * 'invalid_output' when two answers in a row are unusable, otherwise whatever the engine raised ('cancelled' included).
 */
export async function planChannel(engine: AiEngine, input: PlanInput, options: AiRunOptions = {}): Promise<PlanDraft> {
  return askWithRepair(engine, planPrompt(input), (raw) => readPlan(raw, input), options)
}
