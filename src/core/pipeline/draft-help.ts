// "Write it" / "Improve it" for the text of a draft (drafts.refine): the AI writes or improves the title or the text of a reply, of a
// standalone post, or of a new publication, from the same knowledge the AI drafts use (approved facts, prohibited statements, channel
// style, the role of the login) and, for a reply, from the discussion and the comment.
//
// Nothing is stored: the owner reads the text in the editor, changes it and saves it. What the AI hands over passes the checks every AI
// draft passes (cited facts approved, nothing prohibited, no price or promotion without a claim, links only to the product's own
// addresses); an answer that fails is handed back once with the reasons and,
// if it fails again, refused with the reasons. The AI never gives the owner text the pipeline would have blocked.
//
// The parts: what the AI is asked (draft-help-prompt.ts), how its answer is read (draft-help-answer.ts), the checks (ai-text-checks.ts).

import { ApiError } from '../../shared/api'
import type { Channel, DraftHelpField, DraftHelpResult, Id, Opportunity, Product } from '../../shared/types'
import { readyEngine } from '../assist/gate'
import { askWithRepair } from '../assist/kit'
import { found, requireText } from '../channels/errors'
import type { Core } from '../core'
import { AiError, type AiEngine, type AiRunOptions } from '../ports'
import { collapseWhitespace } from '../passports/text'
import { knowledgeKey } from './ai-text-checks'
import { buildReplyContext, ContextError, channelView, loadKnowledge, roleView, type Knowledge, type ReplyContext } from './context'
import { assertReadWhole, draftFormOf, MAX_FORM_TEXT } from './draft-form'
import { readDraftAnswer, type DraftAnswer } from './draft-help-answer'
import { draftHelpPrompt, isWriting, MAX_ABOUT, MAX_INSTRUCTION, type DraftFormInput, type DraftHelpInput, type DraftKind, type DraftSubject } from './draft-help-prompt'
import type { FlowStore } from './store'

export { aiTextProblems, cleanDraft, forChecks, knowledgeKey, type AiTextCheck } from './ai-text-checks'
export { readDraftAnswer, type DraftAnswer } from './draft-help-answer'
export {
  DRAFT_IMPROVE_LABEL,
  DRAFT_WRITE_LABEL,
  draftHelpPrompt,
  isWriting,
  MATERIAL_NOTE,
  MAX_ABOUT,
  MAX_INSTRUCTION,
  searchesFor,
  systemFor,
  type DraftFormInput,
  type DraftHelpInput
} from './draft-help-prompt'

// The owner's text is what the AI is shown: it is never cut (a text that is too long for the AI to read whole is refused, not shortened).
export const MAX_CURRENT = MAX_FORM_TEXT

export interface DraftHelpArgs {
  field: DraftHelpField
  /** A reply card or a standalone card. */
  opportunityId?: Id
  /** The new publication form (no card yet). */
  channelId?: Id
  form: DraftFormInput
  /** The owner's wish for an improvement ("shorter", "friendlier"). */
  instruction?: string
  /** For `post`: what the post is about, in the owner's words. */
  about?: string
  /** For `post`: the session of the Studio the post is made from; the text of its material (notes, documents, transcripts) is read as data. */
  sessionId?: Id
  /** For `post` written from an idea of the Studio: the same call also suggests a picture or a video. */
  propose?: boolean
}

/** Asks the engine; rejects with AiError like the other helps ('invalid_output' after two unusable answers). */
export async function refineDraft(engine: AiEngine, input: DraftHelpInput, options: AiRunOptions = {}): Promise<DraftAnswer> {
  return askWithRepair(engine, draftHelpPrompt(input), (raw) => readDraftAnswer(raw, input), options)
}

/** The AI helper the service calls; injectable so tests can script it. */
export interface DraftHelper {
  refineDraft: typeof refineDraft
}

/** A line the owner typed (a wish, what a post is about): one line, never cut (a cut wish can lose its restriction); too long is refused. */
export function ownerLine(value: unknown, max: number, what: string): string {
  if (value === undefined || value === null) return ''
  if (typeof value !== 'string') throw new ApiError('invalid_input', `${what} must be text.`)
  const line = collapseWhitespace(value)
  if (line.length > max) throw new ApiError('invalid_input', `${what} is longer than ${max} characters. Shorten it.`)
  return line
}

/** What the owner asks for, checked before anything is read for the AI. */
interface HelpRequest {
  field: DraftHelpField
  form: DraftFormInput
  instruction: string
  about: string
  kind: DraftKind
  /** The card the text is for; null for a new publication. */
  opp: Opportunity | null
  channel: Channel
}

/** True for the body of a post, which is written from approved facts and from the owner's material; a reply and a title are not. */
const writesPostBody = ({ kind, field }: HelpRequest): boolean => kind === 'post' && field !== 'title'

export class DraftHelp {
  constructor(
    private readonly core: Core,
    private readonly store: FlowStore,
    private readonly ai: DraftHelper = { refineDraft }
  ) {}

  async refine(args: DraftHelpArgs): Promise<DraftHelpResult> {
    const request = this.request(args)
    const { field, form, instruction, about, channel } = request

    const engine = await readyEngine(this.core)
    const product = this.core.repos.product(channel.productId)
    const knowledge = loadKnowledge(this.core, channel.productId)
    // A post is written from approved facts: without any there is nothing true to say (the same refusal as the AI's own post suggestion).
    // A title is only a heading of the body and asks for none.
    if (writesPostBody(request) && isWriting(request) && knowledge.approved.length === 0) {
      throw new ApiError('no_knowledge', 'There is no approved product knowledge yet. Approve claims in the product passport first.')
    }
    const subject = this.subject(request, product, knowledge)
    const fromStudio = writesPostBody(request) ? this.studioTexts(args.sessionId, channel.productId) : {}
    const suggestion = this.askedSuggestion(args, request)
    const answer = await this.write(engine, { field, subject, form, instruction, about, ...fromStudio, ...suggestion, progressSubject: args.opportunityId ?? args.channelId })
    // The checks ran against the knowledge the AI was given. If it changed while the AI was writing (a fact withdrawn, a statement prohibited),
    // the text is not handed over as checked.
    const nowProduct = this.core.repos.product(channel.productId)
    if (knowledgeKey(loadKnowledge(this.core, channel.productId), nowProduct) !== knowledgeKey(knowledge, product)) {
      throw new ApiError('suggest_failed', 'The product knowledge changed while the AI was writing. Ask again.')
    }
    this.logWritten(request)
    return this.withKeptSuggestion(answer, channel.productId)
  }

  private request(args: DraftHelpArgs): HelpRequest {
    const { field } = args
    if (field !== 'text' && field !== 'title' && field !== 'post') throw new ApiError('invalid_input', 'The AI cannot help with this field.')
    // The editor's text is what the AI is shown, whole: a malformed form is refused, and a text too long to be read whole is refused, never cut.
    const form = draftFormOf(args.form)
    assertReadWhole(form)
    const instruction = ownerLine(args.instruction, MAX_INSTRUCTION, 'What to change')
    const about = ownerLine(args.about, MAX_ABOUT, 'What the post is about')

    const { opp, channel } = this.target(args)
    const kind: DraftKind = opp && opp.kind === 'reply' ? 'reply' : 'post'
    if (kind === 'reply' && field !== 'text') throw new ApiError('invalid_input', 'A reply has a text and no title.')
    return { field, form, instruction, about, kind, opp, channel }
  }

  /** The card or the channel the owner is writing for. A card wins: its channel is the card's. */
  private target(args: DraftHelpArgs): { opp: Opportunity | null; channel: Channel } {
    if (args.opportunityId !== undefined && args.channelId !== undefined) throw new ApiError('invalid_input', 'Name the item or the channel, not both.')
    if (args.opportunityId !== undefined) {
      const opp = this.store.requireOpportunity(requireText(args.opportunityId, 'The item'))
      return { opp, channel: this.store.requireChannel(opp.channelId) }
    }
    const channelId = requireText(args.channelId, 'The channel')
    return { opp: null, channel: found(() => this.core.repos.channel(channelId), 'The channel') }
  }

  private subject({ kind, opp, channel }: HelpRequest, product: Product, knowledge: Knowledge): DraftSubject {
    const reply = kind === 'reply' && opp ? this.replyContext(opp) : null
    return {
      kind,
      channel: channelView(channel),
      product: { name: product.name, website: product.websiteUrl, description: product.description },
      role: roleView(this.core.repos.account(channel.accountId)),
      approved: knowledge.approved,
      prohibited: knowledge.prohibited,
      reply
    }
  }

  private replyContext(opp: Opportunity): ReplyContext {
    try {
      return buildReplyContext(this.core, this.store, opp)
    } catch (error) {
      if (error instanceof ContextError) throw new ApiError('invalid_input', error.message)
      throw error
    }
  }

  /** What the owner gave the session of the Studio a post is made from, and the other angles they kept there; only what there is. */
  private studioTexts(sessionId: Id | undefined, productId: Id): Pick<DraftHelpInput, 'material' | 'keptAngles'> {
    const material = this.core.services.studioMaterials?.excerpt(sessionId, productId) ?? ''
    const keptAngles = this.core.services.studioWriting?.keptAngles(sessionId, productId) ?? ''
    return { ...(material ? { material } : {}), ...(keptAngles ? { keptAngles } : {}) }
  }

  /** The suggestion of a picture or a video comes with a post written whole, never with an improvement of one field. */
  private askedSuggestion({ propose }: DraftHelpArgs, { field, kind }: HelpRequest): Pick<DraftHelpInput, 'proposeIn'> {
    if (propose !== undefined && typeof propose !== 'boolean') throw new ApiError('invalid_input', 'Say whether the AI also suggests a picture or a video.')
    const proposeIn = propose === true && field === 'post' && kind === 'post' ? this.core.settings.app().language : undefined
    return proposeIn ? { proposeIn } : {}
  }

  private async write(engine: AiEngine, input: DraftHelpInput): Promise<DraftAnswer> {
    try {
      return await this.ai.refineDraft(engine, input)
    } catch (error) {
      if (error instanceof AiError) throw new ApiError('suggest_failed', error.message)
      throw error
    }
  }

  /** The log says that a text was written, never what it says. */
  private logWritten(request: HelpRequest): void {
    const { field, kind, channel } = request
    this.core.log.info('pipeline', `The AI ${isWriting(request) ? 'wrote' : 'improved'} the ${field === 'post' ? 'title and text' : field} of a ${kind} draft for ${channel.target}. Nothing is saved.`, channel.id)
  }

  /** The suggestion is kept so that the saved post can show it and "Translate" can read it; the title and the text are not stored. */
  private withKeptSuggestion({ proposed, ...result }: DraftAnswer, productId: Id): DraftHelpResult {
    const suggestion = proposed ? this.core.services.studioWriting?.keepSuggestion(productId, proposed) : undefined
    return suggestion ? { ...result, suggestion } : result
  }
}
