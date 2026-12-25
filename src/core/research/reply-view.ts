// What the owner sees of the reply collection: each linked thread with its stories, their context and clarification drafts, and the manual links.

import { translateText } from '../../shared/i18n'
import type {
  Evidence,
  ManualReplyChannel,
  ResearchClarificationDraft,
  ResearchClarificationReview,
  ResearchDraftTarget,
  ResearchLinkedThreadStatus,
  ResearchRepliesView,
  ResearchReplyMessage,
  ResearchReplyStory,
  ResearchStudy,
  StudyRef
} from '../../shared/research'
import type { Channel, Id } from '../../shared/types'
import { channelLanguage } from '../assist/kit'
import { authorMatchesCurrent } from './reply-author'
import { threadError } from './reply-errors'
import { LINKED_THREAD_SELECT, MESSAGE_SELECT, type ClarificationRow, type LinkedThreadRow, type MessageRow, type ReplyServices } from './reply-rows'

function clarificationSuggestion(channel?: Channel): string {
  const language = channelLanguage(channel?.settings.languages ?? [])
  const text = 'Thanks for sharing your experience! Did you end up paying for that solution, or did you go with a free alternative?'
  if (language === 'English') return text
  if (language === 'Russian') return translateText(text, 'ru')
  return ''
}

function mapMessage(row: MessageRow): ResearchReplyMessage {
  const isOwn = Boolean(row.isOwn)
  return {
    id: row.id,
    linkedThreadId: row.linkedThreadId,
    channelId: row.channelId,
    threadExternalId: row.threadExternalId,
    messageExternalId: row.messageExternalId,
    parentExternalId: row.parentExternalId,
    storyKey: row.storyKey,
    evidenceId: row.evidenceId,
    isOwn,
    url: row.url,
    postedAt: row.postedAt,
    // Message context holds only identity, chronology and source links. The story
    // holds the only quote; no second body copy is needed, including own replies.
    excerpt: '',
    state: row.state,
    unavailableAt: row.unavailableAt,
    firstSeenAt: row.firstSeenAt,
    lastSeenAt: row.lastSeenAt,
    updatedAt: row.updatedAt
  }
}

/** The messages shown around a story, oldest first. */
function storyContext(storyMessages: ResearchReplyMessage[], allMessages: ResearchReplyMessage[]): ResearchReplyMessage[] {
  const byExternal = new Map(allMessages.map((m) => [m.messageExternalId, m]))
  const storyExternalIds = new Set(storyMessages.map((m) => m.messageExternalId))
  const picked = new Map<Id, ResearchReplyMessage>()
  // Include all messages of this story and their ancestor chain within the thread.
  for (const msg of storyMessages) {
    picked.set(msg.id, msg)
    let parentId = msg.parentExternalId
    let depth = 0
    while (parentId && depth < 12) {
      const parent = byExternal.get(parentId)
      if (!parent) break
      picked.set(parent.id, parent)
      parentId = parent.parentExternalId
      depth += 1
    }
  }
  // Include own replies directly replying to any message in this story so the owner sees prior clarifications.
  for (const msg of allMessages) {
    if (msg.isOwn && msg.parentExternalId && storyExternalIds.has(msg.parentExternalId)) {
      picked.set(msg.id, msg)
    }
  }
  return [...picked.values()].sort((a, b) => (a.postedAt ?? a.firstSeenAt).localeCompare(b.postedAt ?? b.firstSeenAt) || a.id.localeCompare(b.id))
}

/** Buyer messages by storyKey -> one story per respondent in the thread. */
function byRespondent(buyerMessages: readonly ResearchReplyMessage[]): Map<string, ResearchReplyMessage[]> {
  const byStory = new Map<string, ResearchReplyMessage[]>()
  for (const msg of buyerMessages) {
    if (!msg.storyKey) continue
    const list = byStory.get(msg.storyKey) ?? []
    list.push(msg)
    byStory.set(msg.storyKey, list)
  }
  return byStory
}

/** Why no clarification can be drafted in a thread; null when it can. */
function clarifyRefusal(row: LinkedThreadRow, authorCurrent: boolean): string | null {
  if (row.threadState === 'removed') return 'The original thread was deleted or removed.'
  if (!row.originalAuthorMatches) return 'Clarification drafts require the same account that wrote the original thread.'
  if (!authorCurrent) return 'The original author account or community changed.'
  return null
}

function reviewOf(draft: ClarificationRow): ResearchClarificationReview | null {
  return draft.contentHash && draft.reviewedAt
    ? { contentHash: draft.contentHash, reviewedAt: draft.reviewedAt, invalidatedAt: draft.invalidatedAt }
    : null
}

/** What the threads of one view share. */
interface ViewedStudy {
  study: ResearchStudy
  evidenceById: ReadonlyMap<Id, Evidence>
  drafts: readonly ClarificationRow[]
}

export class ReplyViews {
  constructor(private readonly services: ReplyServices) {}

  view(ref: StudyRef): ResearchRepliesView {
    const { core, studies, evidence } = this.services
    const study = studies.require(ref)
    const allEvidence = evidence.list(ref)
    const rows = core.db.prepare(`${LINKED_THREAD_SELECT} WHERE study_id = ? ORDER BY rowid DESC`).all(study.id) as LinkedThreadRow[]
    const viewed: ViewedStudy = { study, evidenceById: new Map(allEvidence.map((e) => [e.id, e])), drafts: this.drafts(study.id) }
    const threads = rows.map((row) => this.thread(row, viewed))
    return {
      threads,
      manualChannels: this.manualChannels(study),
      manualLinks: allEvidence.filter((e) => e.origin === 'owner_link'),
      clarificationSuggestion: threads[0]?.clarificationSuggestion ?? clarificationSuggestion()
    }
  }

  /** Every clarification draft of the study with its latest review, newest version first. */
  private drafts(studyId: Id): ClarificationRow[] {
    return this.services.core.db.prepare(`
      SELECT d.id, d.linked_thread_id AS linkedThreadId, d.evidence_id AS evidenceId,
        d.target_message_id AS targetMessageId, d.target_url AS targetUrl, d.version,
        d.channel_id AS channelId, d.account_id AS accountId, d.author_json AS authorJson,
        d.text, d.created_at AS createdAt, d.rejected_at AS rejectedAt,
        r.content_hash AS contentHash, r.reviewed_at AS reviewedAt, r.invalidated_at AS invalidatedAt
      FROM research_clarification_drafts d
      LEFT JOIN research_clarification_reviews r ON r.id = (
        SELECT id FROM research_clarification_reviews WHERE clarification_id = d.id ORDER BY rowid DESC LIMIT 1
      )
      WHERE d.study_id = ?
      ORDER BY d.version DESC, d.rowid DESC
    `).all(studyId) as ClarificationRow[]
  }

  private thread(row: LinkedThreadRow, viewed: ViewedStudy): ResearchLinkedThreadStatus {
    const { core } = this.services
    const target = JSON.parse(row.targetJson) as ResearchDraftTarget
    const authorCurrent = authorMatchesCurrent(core, viewed.study, target)
    const messageRows = core.db.prepare(`${MESSAGE_SELECT} WHERE linked_thread_id = ? ORDER BY COALESCE(posted_at, first_seen_at) ASC, rowid ASC`)
      .all(row.id) as MessageRow[]
    const allMessages = messageRows.map(mapMessage)
    const buyerMessages = allMessages.filter((m) => !m.isOwn)
    const activeMessages = buyerMessages.filter((m) => m.state === 'active').length
    const stories = this.stories(row, viewed, allMessages, byRespondent(buyerMessages))
    const canClarifyReason = clarifyRefusal(row, authorCurrent)

    return {
      id: row.id,
      questionVersion: row.questionVersion,
      target,
      externalId: row.externalId,
      url: row.url,
      provenance: row.provenance,
      originalAuthorMatches: Boolean(row.originalAuthorMatches),
      verifiedAt: row.verifiedAt,
      lastRunAt: row.lastRunAt,
      lastSuccessAt: row.lastSuccessAt,
      lastError: threadError(row),
      lastErrorKind: row.lastErrorKind,
      threadState: row.threadState,
      removedAt: row.removedAt,
      incompleteLastRead: Boolean(row.incompleteLastRead),
      newReplies: row.newReplies,
      uniqueMessages: buyerMessages.length,
      activeMessages,
      deletedMessages: buyerMessages.length - activeMessages,
      ownMessages: allMessages.length - buyerMessages.length,
      storyCount: stories.length,
      authorCurrent,
      canClarify: canClarifyReason === null,
      canClarifyReason,
      clarificationSuggestion: clarificationSuggestion(core.repos.listChannels().find((c) => c.id === target.channelId)),
      stories
    }
  }

  private stories(row: LinkedThreadRow, viewed: ViewedStudy, allMessages: ResearchReplyMessage[], byStory: ReadonlyMap<string, ResearchReplyMessage[]>): ResearchReplyStory[] {
    const msgById = new Map(allMessages.map((m) => [m.id, m]))
    const threadDrafts = viewed.drafts.filter((draft) => draft.linkedThreadId === row.id)
    const stories: ResearchReplyStory[] = []
    for (const [storyKey, messages] of byStory.entries()) {
      const evidenceId = messages.find((m) => m.evidenceId !== null)?.evidenceId ?? null
      const evidence = evidenceId ? viewed.evidenceById.get(evidenceId) : undefined
      if (!evidenceId || !evidence) continue
      stories.push({
        storyKey,
        evidenceId,
        evidence,
        messages,
        context: storyContext(messages, allMessages),
        clarifyTargetMessageId: messages.filter((m) => m.state === 'active').at(-1)?.id ?? null,
        clarifications: threadDrafts
          .filter((draft) => draft.evidenceId === evidenceId)
          .map((draft) => this.clarification(draft, viewed.study, row, msgById.get(draft.targetMessageId)))
      })
    }
    // Show newest stories first.
    return stories.sort((a, b) => b.evidence.firstSeenAt.localeCompare(a.evidence.firstSeenAt))
  }

  private clarification(draft: ClarificationRow, study: ResearchStudy, row: LinkedThreadRow, targetMsg: ResearchReplyMessage | undefined): ResearchClarificationDraft {
    const author = JSON.parse(draft.authorJson) as ResearchDraftTarget
    return {
      id: draft.id,
      linkedThreadId: draft.linkedThreadId,
      evidenceId: draft.evidenceId,
      targetMessageId: draft.targetMessageId,
      targetUrl: draft.targetUrl,
      version: draft.version,
      author,
      text: draft.text,
      createdAt: draft.createdAt,
      rejectedAt: draft.rejectedAt,
      review: reviewOf(draft),
      authorCurrent: authorMatchesCurrent(this.services.core, study, author),
      targetActive: row.threadState === 'verifiable' && targetMsg?.state === 'active' && !targetMsg.isOwn
    }
  }

  private manualChannels(study: ResearchStudy): ManualReplyChannel[] {
    return this.services.core.repos.listChannels()
      .filter((c) => c.productId === study.productId)
      .map((channel) => {
        const account = this.services.core.repos.account(channel.accountId)
        const cap = channel.capabilities.find((entry) => entry.key === 'read_comments')
        const readsComments = channel.platform === 'reddit' && channel.connectorId === 'reddit' &&
          channel.reads && !(cap && (cap.status === 'unavailable' || cap.status === 'restricted'))
        return {
          id: channel.id,
          platform: channel.platform,
          target: channel.target,
          account: account.label,
          readsComments
        }
      })
  }
}
