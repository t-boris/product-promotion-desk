// What every post the AI proposes for a channel (publication-suggestion.ts, publication-update.ts, publication-personal.ts) goes through: the question to the
// engine, the reading of its answer, the refusal of an unsafe one, and the draft that waits for the owner.

import { ApiError } from '../../shared/api'
import { hasTopicField } from '../../shared/topic-tag'
import type { Channel, Id, Opportunity } from '../../shared/types'
import type { Core } from '../core'
import { AiError, type AiTask } from '../ports'
import type { RoleView } from './context'
import { withRole } from './role'
import type { FlowStore } from './store'
import { errorMessage } from './util'

export const AI_TIMEOUT_MS = 180_000

/** What the proposals work with. */
export interface ProposalDesk {
  core: Core
  store: FlowStore
}

interface PostQuestion<T> {
  /** Built once there is an engine to ask; what fails in it is told as the AI not being available. */
  task: () => AiTask
  parse: (raw: string) => T
  /** What the owner is told when no answer came, and when the answer cannot be read. */
  unavailable: (why: string) => string
  unusable: (why: string) => string
}

/** Asks the engine for one post. Whatever goes wrong is said to the owner in words. */
export async function askForPost<T>(core: Core, question: PostQuestion<T>): Promise<T> {
  let raw: string
  try {
    raw = await core.engines.require().run(question.task())
  } catch (error) {
    throw new ApiError('ai_unavailable', question.unavailable(error instanceof AiError ? error.message : errorMessage(error)))
  }
  try {
    return question.parse(raw)
  } catch (error) {
    throw new ApiError('ai_invalid', question.unusable(errorMessage(error)))
  }
}

/** Refuses a post the checks found something wrong with; `what` names it to the owner. */
export function refuseUnsafe(what: string, violations: string[]): void {
  if (violations.length > 0) throw new ApiError('blocked', `${what} was blocked by the safety checks: ${violations.join('; ')}.`)
}

/** How the card of a proposed post says where it came from. */
export const originPrefix = (origin: string | undefined, otherwise = ''): string => (origin ? `${origin}. ` : otherwise)

export interface ProposedPost {
  channel: Channel
  /** What the card says about the post. */
  reason: string
  content: { title: string; text: string; link: string | null; topicTag: string | null }
  rationale: string
  role: RoleView | null
  knowledgeVersionId: Id | null
  usedClaimLineageIds: Id[]
  /** Done with the new item inside the same transaction, before its draft is stored: what it throws undoes the item. */
  onCreated?: (opportunityId: Id) => void
}

/** Stores the post as a draft: posts always wait for the owner. */
export function saveProposedPost({ core, store }: ProposalDesk, post: ProposedPost): Opportunity {
  const { channel, content } = post
  // The topic is kept only where the platform's composer has a field for it (the AI is asked for one only there).
  const topicTag = hasTopicField(channel.platform) ? content.topicTag : null
  const opp = core.db.transaction(() => {
    const created = store.createStandalone(channel, 'draft', post.reason)
    post.onCreated?.(created.id)
    store.insertDraft(
      created.id,
      { title: content.title, text: content.text, link: content.link, attachments: [], topicTag },
      { knowledgeVersionId: post.knowledgeVersionId, usedClaimLineageIds: post.usedClaimLineageIds, rationale: withRole(post.rationale, post.role), author: 'ai' }
    )
    return created
  })()
  store.notify()
  return opp
}

/** What the channel has posted lately, to keep the AI from repeating itself. */
export function previousPosts(core: Core, channelId: Id): string[] {
  return (
    core.db
      .prepare("SELECT d.title, d.text FROM opportunities o JOIN drafts d ON d.opportunity_id = o.id WHERE o.channel_id = ? AND o.kind = 'standalone' AND o.state NOT IN ('cancelled') ORDER BY d.created_at DESC, d.rowid DESC LIMIT 20")
      .all(channelId) as { title: string | null; text: string }[]
  )
    .slice(0, 8)
    .map((d) => d.title || d.text.slice(0, 80))
}
