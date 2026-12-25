// "Change a part" (drafts.editSection): the service that takes the post as it is, the characters the owner selected and what they want changed, asks the engine for the new
// section only and hands it back with where it goes. The prompt and the checks are in section-edit.ts; nothing is stored here: the owner sees the old and the new side by side,
// uses the new or keeps their own, and the post is saved like any other. The log says that a part was changed, never what it says.

import { ApiError } from '../../shared/api'
import { SECTION_QUICKS, type DraftSource, type Id, type SectionEditResult, type SectionQuick } from '../../shared/types'
import { readyEngine } from '../assist/gate'
import { askWithRepair } from '../assist/kit'
import type { Core } from '../core'
import { AiError, type AiEngine, type AiRunOptions } from '../ports'
import { loadKnowledge, postChannelView, roleView } from './context'
import { MAX_CURRENT, knowledgeKey, ownerLine } from './draft-help'
import { postTarget } from './compose-flow'
import { MAX_SECTION, MAX_SECTION_WISH, readSectionAnswer, sectionPrompt, sectionWish, splitSection, type SectionAnswer, type SectionInput, type SplitSection } from './section-edit'
import type { FlowStore } from './store'

export interface SectionArgs {
  channelId?: Id
  opportunityId?: Id
  form: { title: string; text: string }
  start: number
  end: number
  quick?: SectionQuick
  instruction?: string
}

/** The part of the engine call the service owns, injectable so the tests script it. */
export interface SectionEditorAi {
  editSection(engine: AiEngine, input: SectionInput, options?: AiRunOptions): Promise<SectionAnswer>
}

export async function editSection(engine: AiEngine, input: SectionInput, options: AiRunOptions = {}): Promise<SectionAnswer> {
  return askWithRepair(engine, sectionPrompt(input), (raw) => readSectionAnswer(raw, input), options)
}

/** What the owner asked for, checked: the draft as it is, the part they selected and the words about the change. */
type SectionRequest = Pick<SectionInput, 'title' | 'text' | 'start' | 'end' | 'split' | 'wish'>

function readForm(form: unknown): { title: string; text: string } {
  const { title, text } = (typeof form === 'object' && form !== null ? form : {}) as { title?: unknown; text?: unknown }
  if (typeof title !== 'string' || typeof text !== 'string') throw new ApiError('invalid_input', 'The draft is missing its title and text.')
  if (text.length > MAX_CURRENT) throw new ApiError('invalid_input', 'The draft is too long for the AI to read whole.')
  return { title, text }
}

/** The selection is characters of the text as the owner sees it now: whole numbers inside the text, at least one character. */
function readSelection(text: string, start: number, end: number): SplitSection {
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end > text.length || start >= end) {
    throw new ApiError('invalid_input', 'Select the part of the text that should change.')
  }
  if (end - start > MAX_SECTION) throw new ApiError('invalid_input', `The selection is longer than ${MAX_SECTION} characters. Select a smaller part.`)
  const split = splitSection(text, start, end)
  if (split.core.trim() === '') throw new ApiError('invalid_input', 'Select words, not only blank space.')
  return split
}

function readWish(args: SectionArgs): string {
  if (args.quick !== undefined && !SECTION_QUICKS.includes(args.quick)) throw new ApiError('invalid_input', 'The AI cannot change a part that way.')
  const instruction = ownerLine(args.instruction, MAX_SECTION_WISH, 'What to change')
  if (args.quick === undefined && instruction === '') throw new ApiError('invalid_input', 'Say what should change: shorter, longer, simpler, warmer, or your own words.')
  return sectionWish(args.quick, instruction)
}

function readRequest(args: SectionArgs): SectionRequest {
  const { title, text } = readForm(args.form)
  const split = readSelection(text, args.start, args.end)
  return { title, text, start: args.start, end: args.end, split, wish: readWish(args) }
}

/** The owner is told of the pictures the new part does not hold. */
function pictureNotes(dropped: string[]): string[] {
  if (dropped.length === 0) return []
  return [`${dropped.length === 1 ? 'A picture is' : `${dropped.length} pictures are`} not in the new part. They stay with the post; put them back where you want them.`]
}

export class SectionEditor {
  constructor(
    private readonly core: Core,
    private readonly store: FlowStore,
    private readonly ai: SectionEditorAi = { editSection }
  ) {}

  async edit(args: SectionArgs): Promise<SectionEditResult> {
    const request = readRequest(args)
    const { opp, channel } = postTarget(this.core, this.store, args)
    if (opp && opp.kind === 'reply') throw new ApiError('invalid_input', 'A reply has no parts to change here.')
    const engine = await readyEngine(this.core)
    const product = this.core.repos.product(channel.productId)
    const knowledge = loadKnowledge(this.core, channel.productId)
    const answer = await this.ask(engine, {
      ...request,
      subject: {
        channel: postChannelView(channel),
        product: { name: product.name, website: product.websiteUrl, description: product.description },
        role: roleView(this.core.repos.account(channel.accountId)),
        approved: knowledge.approved,
        prohibited: knowledge.prohibited
      },
      progressSubject: args.opportunityId ?? args.channelId
    })
    const nowProduct = this.core.repos.product(channel.productId)
    if (knowledgeKey(loadKnowledge(this.core, channel.productId), nowProduct) !== knowledgeKey(knowledge, product)) {
      throw new ApiError('suggest_failed', 'The product knowledge changed while the AI was writing. Ask again.')
    }
    this.core.log.info('pipeline', `The AI changed a part of a post for ${channel.target}. Nothing was saved.`)
    const sources: DraftSource[] = answer.sources
    return { start: request.start, end: request.end, replacement: answer.replacement, ...(sources.length > 0 ? { sources } : {}), notes: pictureNotes(answer.droppedPictures) }
  }

  private async ask(engine: AiEngine, input: SectionInput): Promise<SectionAnswer> {
    try {
      return await this.ai.editSection(engine, input)
    } catch (error) {
      if (error instanceof AiError) throw new ApiError('suggest_failed', error.message)
      throw error
    }
  }
}
