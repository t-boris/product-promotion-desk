// The AI in the quick-post composer (REQ-004, DEC-039, DEC-040, DEC-042, DEC-043): the caption, the picture, the search for trends and the marketer.
//
// Four helps, each the owner's own press, none of them stores or changes anything: the owner reads the answer and presses to use it. Every text the AI hands
// over passes the checks every AI draft passes (`aiTextProblems`: cited facts approved, nothing prohibited, no price or promotion without a claim, links only to
// the product's own addresses), plus what the platform's form asks of a caption (its limit, plain
// text). An answer that fails is handed back once with the reasons and, if it fails again, refused with them. If the approved knowledge changes while the AI
// works, the answer is refused: the checks ran against facts that are gone.
//
// The search for trends is read-only (see browser-agent/research.ts): the AI looks at the platform's own search pages in the channel's account's browser,
// the application opens them, and nothing is clicked, typed, followed or posted. What it saw is data from strangers; it reaches the angle step fenced as data,
// and what the owner is shown is lines that passed the same filter the triage uses.
//
// The marketer's goal is read from the approved knowledge and from nothing else (DEC-043): no field of the product, no field of the post. The owner is
// shown the goal that was used and the approved facts it rests on.

import { ApiError } from '../../shared/api'
import { platformLabel } from '../../shared/post-format'
import {
  QUICK_ANGLE_MAX,
  QUICK_IDEA_MAX,
  QUICK_ILLUSTRATION_MAX,
  QUICK_LOOK_MODES,
  QUICK_SEARCH_WISH_MAX,
  QUICK_WISH_MAX,
  quickTrendsSubject,
  type QuickAngle,
  type QuickAssessArgs,
  type QuickAssessment,
  type QuickCaptionArgs,
  type QuickCaptionResult,
  type QuickLookMode,
  type QuickPictureArgs,
  type QuickPictureFacts,
  type QuickPictureResult,
  type QuickTopic,
  type QuickTrendsArgs,
  type QuickTrendsResult
} from '../../shared/quick-ai'
import { CARD_COLOURS, CARD_HEADLINE_MAX, CARD_STYLES, QUICK_PLATFORMS } from '../../shared/quick-post'
import type { Channel, Id, Product } from '../../shared/types'
import { readyEngine } from '../assist/gate'
import { askWithRepair, isRecord } from '../assist/kit'
import { RESEARCH_MAX_TOPICS, TopicList, type ResearchMissionRequest, type ResearchMissionService, type ResearchOutcome } from '../browser-agent/research'
import { found, requireText } from '../channels/errors'
import type { Core } from '../core'
import { collapseWhitespace } from '../passports/text'
import { AiError, type AiEngine, type AiRunOptions } from '../ports'
import { loadKnowledge, postChannelView, roleView, type Knowledge } from './context'
import { knowledgeKey, ownerLine } from './draft-help'
import { quickAnglePrompt, readQuickAngle, type AngleInput } from './quick-angle'
import { quickAssessPrompt, readQuickAssessment, type AssessInput } from './quick-assess'
import { isWritingCaption, quickCaptionPrompt, readQuickCaption, type CaptionInput, type QuickCaptionAnswer, type WholePost } from './quick-caption'
import { oneOf } from './quick-checks'
import { interrupted, lookBrief, lookDone, lookProblem, neededFromOwner, planLook, type Look, type NoTopics } from './quick-look'
import { quickPicturePrompt, readQuickPicture, type PictureInput } from './quick-picture'
import type { QuickSubject } from './quick-subject'

export { QUICK_ANGLE_LABEL, quickAnglePrompt, readQuickAngle, type AngleInput } from './quick-angle'
export { QUICK_ASSESS_LABEL, quickAssessPrompt, readQuickAssessment, type AssessInput } from './quick-assess'
export { QUICK_CAPTION_LABEL, isWritingCaption, quickCaptionPrompt, readQuickCaption, type CaptionInput, type QuickCaptionAnswer } from './quick-caption'
export { QUICK_PICTURE_LABEL, quickPicturePrompt, readQuickPicture, type PictureInput } from './quick-picture'
export { quickContext, type QuickSubject } from './quick-subject'

/** The caption and the card's headline the AI is shown, whole: a text too long to be read whole is refused, never cut. */
const MAX_CURRENT = 20_000

// ───────────────────────────── asking the engine ─────────────────────────────

/** The AI helpers the service calls; injectable so tests can script them. Each rejects with AiError like the other helps ('invalid_output' after two unusable answers). */
export interface QuickHelper {
  caption(engine: AiEngine, input: CaptionInput, options?: AiRunOptions): Promise<QuickCaptionAnswer>
  picture(engine: AiEngine, input: PictureInput, options?: AiRunOptions): Promise<QuickPictureResult>
  angle(engine: AiEngine, input: AngleInput, subject: string, options?: AiRunOptions): Promise<QuickAngle>
  assess(engine: AiEngine, input: AssessInput, options?: AiRunOptions): Promise<QuickAssessment>
}

export const realQuickHelper: QuickHelper = {
  caption: (engine, input, options = {}) => askWithRepair(engine, quickCaptionPrompt(input), (raw) => readQuickCaption(raw, input), options),
  picture: (engine, input, options = {}) => askWithRepair(engine, quickPicturePrompt(input), (raw) => readQuickPicture(raw, input), options),
  angle: (engine, input, subject, options = {}) => askWithRepair(engine, quickAnglePrompt(input, subject), (raw) => readQuickAngle(raw, input), options),
  assess: (engine, input, options = {}) => askWithRepair(engine, quickAssessPrompt(input), (raw) => readQuickAssessment(raw, input), options)
}

// ───────────────────────────── the service ─────────────────────────────

/** The ways a search cannot even start that are not the page's fault: the account is busy or signed out, the engine is not ready or cannot work the browser. */
const NOT_STARTED = new Set(['agent_running', 'not_ready', 'no_engine', 'engine_cannot_drive', 'engine_unavailable', 'no_agent_bridge', 'browser_busy'])

interface Prepared {
  engine: AiEngine
  subject: QuickSubject
  channel: Channel | null
  /** What the checks ran against: if the knowledge differs when the answer arrives, the answer is refused. */
  knowledge: Knowledge
  productId: Id
  key: string
}

/** A text the owner's page holds: whole, never cut. A text too long to be read whole is refused. */
function wholeText(value: unknown, what: string): string {
  if (value === undefined || value === null) return ''
  if (typeof value !== 'string') throw new ApiError('invalid_input', `${what} must be text.`)
  if (value.length > MAX_CURRENT) throw new ApiError('invalid_input', `${what} is too long for the AI to read whole (up to ${MAX_CURRENT} characters).`)
  return value
}

/** What the owner's page holds for a caption or a picture, read and measured in one place. */
function ownerWords(args: Pick<QuickCaptionArgs, 'wish' | 'caption' | 'headline' | 'angle' | 'idea'>): Pick<CaptionInput, 'wish' | 'caption' | 'headline' | 'angle' | 'idea'> {
  return {
    wish: ownerLine(args.wish, QUICK_WISH_MAX, 'What to change'),
    caption: wholeText(args.caption, 'The caption'),
    headline: collapseWhitespace(wholeText(args.headline, 'The headline')),
    angle: ownerLine(args.angle, QUICK_ANGLE_MAX, 'The angle'),
    idea: ownerLine(args.idea, QUICK_IDEA_MAX, 'The idea')
  }
}

/** A yes or no the page may leave out; anything else is refused with `message`. */
function assertYesNo(value: unknown, message: string): void {
  if (value !== undefined && typeof value !== 'boolean') throw new ApiError('invalid_input', message)
}

function illustrationFacts(value: Record<string, unknown>): QuickPictureFacts {
  if (typeof value.description !== 'string') throw new ApiError('invalid_input', 'The illustration needs its description.')
  return { kind: 'illustration', description: collapseWhitespace(value.description).slice(0, QUICK_ILLUSTRATION_MAX) }
}

function cardFacts(value: Record<string, unknown>): QuickPictureFacts {
  if (typeof value.headline !== 'string' || !oneOf(CARD_STYLES, value.style) || !oneOf(CARD_COLOURS, value.colour)) throw new ApiError('invalid_input', 'The card needs its headline, style and colour.')
  return { kind: 'card', headline: collapseWhitespace(value.headline).slice(0, CARD_HEADLINE_MAX * 2), style: value.style, colour: value.colour }
}

function pictureFactsOf(value: unknown): QuickPictureFacts {
  if (!isRecord(value)) throw new ApiError('invalid_input', 'Say what the picture is.')
  if (value.kind === 'file' || value.kind === 'video' || value.kind === 'none') return { kind: value.kind }
  if (value.kind === 'illustration') return illustrationFacts(value)
  if (value.kind === 'card') return cardFacts(value)
  throw new ApiError('invalid_input', 'The picture is a card, an illustration, a file, a video or none yet.')
}

function lookModeOf(value: QuickTrendsArgs['mode']): QuickLookMode {
  const mode: QuickLookMode = value === undefined ? 'trends' : value
  if (!QUICK_LOOK_MODES.includes(mode)) throw new ApiError('invalid_input', 'The AI can look for trends, for what is happening now, or analyse the feed.')
  return mode
}

export class QuickHelp {
  constructor(
    private readonly core: Core,
    private readonly ai: QuickHelper = realQuickHelper
  ) {}

  /** Writes the caption (the field is empty) or improves it. Nothing is saved: the owner reads it and presses to use it. */
  async caption(args: QuickCaptionArgs): Promise<QuickCaptionResult> {
    const words = ownerWords(args)
    const prepared = await this.prepare(args)
    const writing = isWritingCaption(words)
    // A caption written from nothing stands on approved facts, as the AI's own posts do.
    if (writing && prepared.knowledge.approved.length === 0) throw noKnowledge()
    assertYesNo(args.video, 'Say whether the post shows a video.')
    assertYesNo(args.propose, 'Say whether the AI also suggests a picture or a video.')
    const session = this.sessionTexts(args)
    assertYesNo(args.carousel, 'Say whether the form can show a carousel.')
    const video = args.video === true
    // The headline and the suggestion come with a post written whole; an improvement of the owner's caption changes the caption only.
    const propose = args.propose === true && writing ? this.wholePost(video, args.carousel === true) : undefined
    const input: CaptionInput = { subject: prepared.subject, ...words, ...session, video, ...(propose ? { propose } : {}) }
    const answer = await this.ask(() => this.ai.caption(prepared.engine, input))
    this.current(prepared)
    const result = this.captionResult(prepared.productId, answer)
    this.core.log.info('pipeline', `The AI ${writing ? 'wrote' : 'improved'} the caption of a ${video ? 'video' : 'picture'} post for ${platformLabel(prepared.subject.platform)}. Nothing is saved.`, prepared.channel?.id)
    return result
  }

  /** What the Studio's session the post is made from adds: the text of its material and the other angles kept in it. */
  private sessionTexts(args: QuickCaptionArgs): Pick<CaptionInput, 'material' | 'keptAngles'> {
    const material = this.core.services.studioMaterials?.excerpt(args.sessionId, args.productId) ?? ''
    const keptAngles = this.core.services.studioWriting?.keptAngles(args.sessionId, args.productId) ?? ''
    return { ...(material ? { material } : {}), ...(keptAngles ? { keptAngles } : {}) }
  }

  /** What is asked for besides the caption; a card's headline and a carousel only where the post has no video. */
  private wholePost(video: boolean, carousel: boolean): WholePost {
    return { language: this.core.settings.app().language, headline: !video, ...(carousel && !video ? { carousel: true } : {}) }
  }

  /** The suggestion is kept so that the saved post can show it and "Translate" can read it; the caption and the headline are not stored. */
  private captionResult(productId: Id, answer: QuickCaptionAnswer): QuickCaptionResult {
    const suggestion = answer.proposed ? this.core.services.studioWriting?.keepSuggestion(productId, answer.proposed) : undefined
    return { caption: answer.caption, ...(answer.headline ? { headline: answer.headline } : {}), ...(suggestion ? { suggestion } : {}), ...(answer.slides ? { slides: answer.slides } : {}) }
  }

  /** Proposes what the picture is: a card's headline, style and colour, or an illustration's description. Nothing is made or saved. */
  async picture(args: QuickPictureArgs): Promise<QuickPictureResult> {
    if (args.kind !== 'card' && args.kind !== 'illustration') throw new ApiError('invalid_input', 'The AI proposes a card or an illustration.')
    const words = ownerWords(args)
    const prepared = await this.prepare(args)
    // With a caption (or an angle, or an idea) to work from the picture is made from it; with none it stands on approved facts alone.
    if (words.caption.trim() === '' && words.angle === '' && words.idea === '' && prepared.knowledge.approved.length === 0) throw noKnowledge()
    const input: PictureInput = { subject: prepared.subject, kind: args.kind, ...words }
    const result = await this.ask(() => this.ai.picture(prepared.engine, input))
    this.current(prepared)
    this.core.log.info('pipeline', `The AI proposed ${args.kind === 'card' ? 'a card' : 'an illustration'} for a picture post for ${platformLabel(prepared.subject.platform)}. Nothing is made or saved.`, prepared.channel?.id)
    return result
  }

  /** The marketer: judges the caption and the picture against the promotion goal the approved knowledge states. Nothing is changed. */
  async assess(args: QuickAssessArgs): Promise<QuickAssessment> {
    const caption = wholeText(args.caption, 'The caption')
    const picture = pictureFactsOf(args.picture)
    const angle = ownerLine(args.angle, QUICK_ANGLE_MAX, 'The angle')
    const idea = ownerLine(args.idea, QUICK_IDEA_MAX, 'The idea')
    const prepared = await this.prepare(args)
    // The goal is read from the approved knowledge: with none there is nothing to judge against.
    if (prepared.knowledge.approved.length === 0) throw noKnowledge()
    const input: AssessInput = { subject: prepared.subject, caption, picture, angle, idea }
    const result = await this.ask(() => this.ai.assess(prepared.engine, input))
    this.current(prepared)
    this.core.log.info('pipeline', `The AI assessed a picture post for ${platformLabel(prepared.subject.platform)} (${result.verdict}). Nothing is changed.`, prepared.channel?.id)
    return result
  }

  /**
   * The search for trends: only on the owner's press. The AI looks at the platform's search pages in the channel's account's browser (read-only) and the
   * topics it saw become an angle. Whatever cannot be done is a state with a message, not an error: the owner can write and make the picture all the same.
   */
  async trends(args: QuickTrendsArgs): Promise<QuickTrendsResult> {
    const wish = ownerLine(args.wish, QUICK_SEARCH_WISH_MAX, 'What to look for')
    const mode = lookModeOf(args.mode)
    const channelId = requireText(args.channelId, 'The channel')
    const channel = found(() => this.core.repos.channel(channelId), 'The channel')
    // Any channel: the look is made on the channel's own site (DEC-045), so it is not held to the platforms the picture posts are made for.
    const prepared = await this.prepare({ productId: args.productId, channelId, platform: channel.platform }, true)
    if (prepared.knowledge.approved.length === 0) throw noKnowledge()
    const look = planLook(channel, mode, wish)
    if (look.hosts.length === 0) throw new ApiError('invalid_input', 'The address of this channel cannot be opened in the browser.')
    const missions = this.core.services.researchMissions
    if (!missions) return { state: 'unavailable', message: 'The AI browser is not available in this build, so the look cannot be made. Write the caption and make the picture yourself.' }
    if (look.places.length === 0) return { state: 'unavailable', message: 'There is nothing to search for yet: say what to look for, or add topics to the channel.' }

    const account = this.core.repos.account(channel.accountId)
    const ready = await missions.researchReady(account.id)
    if (!ready.ready) return { state: 'unavailable', message: ready.reason ?? 'The AI cannot work in this account now.' }

    const list = new TopicList(RESEARCH_MAX_TOPICS)
    const outcome = await this.search(missions, { accountId: account.id, subject: quickTrendsSubject(channel.id), hosts: look.hosts, brief: lookBrief(look, account.label, prepared.subject), record: list.record }, channel.id)
    if ('state' in outcome) return outcome
    return interrupted(outcome) ?? (await this.trendsFrom(outcome, list.topics, look, prepared))
  }

  /** Runs the look. One that could not start, or broke, is an answer in words. */
  private async search(missions: ResearchMissionService, request: ResearchMissionRequest, channelId: Id): Promise<ResearchOutcome | NoTopics> {
    try {
      return await missions.research(request)
    } catch (error) {
      if (error instanceof ApiError && NOT_STARTED.has(error.code)) return { state: 'unavailable', message: error.message }
      this.core.log.error('pipeline', `The search for trends stopped unexpectedly: ${error instanceof Error ? error.message : String(error)}`, channelId)
      return { state: 'failed', message: 'The search stopped unexpectedly. Write the caption and make the picture yourself, or try again.' }
    }
  }

  /** What the owner is shown of a look that ended. What it recorded before a problem is still worth reading. */
  private async trendsFrom(outcome: ResearchOutcome, topics: QuickTopic[], look: Look, prepared: Prepared): Promise<QuickTrendsResult> {
    const problem = lookProblem(outcome)
    if (topics.length === 0) {
      const state = neededFromOwner(outcome) ? 'needs_owner' : 'failed'
      return { state, message: problem ?? 'The search found nothing it could use. Write the caption and make the picture yourself, or try again with something to look for.' }
    }
    const { angle, note } = await this.angleFrom(topics, look, prepared, problem)
    try {
      this.current(prepared)
    } catch {
      return { state: 'failed', message: 'The product knowledge changed while the AI worked. Search again.' }
    }
    this.core.log.info('pipeline', `The AI ${lookDone(look)} for ${look.channel.target}: ${topics.length} topic${topics.length === 1 ? '' : 's'}. Nothing is stored.`, look.channel.id)
    return { state: 'ready', topics, angle, searched: look.queries, note }
  }

  /** The topics are data from strangers: a tool-free call turns them into an angle, with the approved knowledge beside them. Without an angle the topics stand. */
  private async angleFrom(topics: QuickTopic[], look: Look, prepared: Prepared, problem: string | null): Promise<{ angle: QuickAngle | null; note: string | null }> {
    try {
      const angle = await this.ai.angle(prepared.engine, { subject: prepared.subject, topics, wish: look.wish }, quickTrendsSubject(look.channel.id))
      return { angle, note: problem ? `${problem} These are the topics found so far.` : null }
    } catch (error) {
      if (!(error instanceof AiError)) throw error
      return { angle: null, note: `The AI saw these topics but could not form an angle from them (${error.message}). Read them and write your own.` }
    }
  }

  // ───────────── shared steps ─────────────

  /** Runs one AI help; its failure is the owner's `suggest_failed`, with the reason in words. */
  private async ask<T>(run: () => Promise<T>): Promise<T> {
    try {
      return await run()
    } catch (error) {
      if (error instanceof AiError) throw new ApiError('suggest_failed', error.message)
      throw error
    }
  }

  /** The checks ran against the knowledge the AI was given. If it changed while the AI worked (a fact withdrawn, a statement prohibited), the answer is not handed over as checked. */
  private current(prepared: Prepared): void {
    const product = this.core.repos.product(prepared.productId)
    if (knowledgeKey(loadKnowledge(this.core, prepared.productId), product) !== prepared.key) {
      throw new ApiError('suggest_failed', 'The product knowledge changed while the AI worked. Ask again.')
    }
  }

  /** The product, the platform's form, the channel when the composer names one, the approved knowledge and a ready engine. Refuses what is not a quick post, unless `anyPlatform` (the look at a channel, DEC-045). */
  private async prepare(args: { productId: Id; channelId?: Id | null; platform: string }, anyPlatform = false): Promise<Prepared> {
    const productId = requireText(args.productId, 'The product')
    const product = found(() => this.core.repos.product(productId), 'The product')
    if (typeof args.platform !== 'string' || (!anyPlatform && !QUICK_PLATFORMS.includes(args.platform))) throw new ApiError('invalid_input', 'The AI helps with the picture posts of Instagram, Threads and Facebook.')
    const channel = this.channelFor(args, product)
    const engine = await readyEngine(this.core)
    const knowledge = loadKnowledge(this.core, product.id)
    const subject: QuickSubject = {
      platform: args.platform,
      channel: channel ? postChannelView(channel) : null,
      product: { name: product.name, website: product.websiteUrl, description: product.description },
      role: channel ? roleView(this.core.repos.account(channel.accountId)) : null,
      approved: knowledge.approved,
      prohibited: knowledge.prohibited
    }
    return { engine, subject, channel, knowledge, productId: product.id, key: knowledgeKey(knowledge, product) }
  }

  /** The channel the composer names, held to the product and the platform; null when it names none. */
  private channelFor(args: { channelId?: Id | null; platform: string }, product: Product): Channel | null {
    if (args.channelId === undefined || args.channelId === null) return null
    const channelId = requireText(args.channelId, 'The channel')
    const channel = found(() => this.core.repos.channel(channelId), 'The channel')
    if (channel.productId !== product.id) throw new ApiError('invalid_input', 'That channel is not a channel of this product.')
    if (channel.platform !== args.platform) throw new ApiError('invalid_input', 'That channel is not on this platform.')
    return channel
  }
}

const noKnowledge = (): ApiError => new ApiError('no_knowledge', 'There is no approved product knowledge yet. Approve claims in the product passport first.')
