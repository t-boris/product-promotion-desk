// The clarification question to one buyer's reply as the owner edits it: its text, what blocks saving and reviewing it, and the actions on it.
import { useState } from 'react'
import type { ResearchClarificationDraft, ResearchLinkedThreadStatus, ResearchReplyStory, ResearchStudy } from '../../../../shared/research'
import { call, useAction } from '../../hooks'

export interface ClarificationEditorProps {
  study: ResearchStudy
  thread: ResearchLinkedThreadStatus
  story: ResearchReplyStory
  suggestion: string
  reload: () => void
}

export function latestClarification(story: ResearchReplyStory) {
  return story.clarifications.find((draft) => draft.targetMessageId === story.clarifyTargetMessageId)
}

export function clarificationEditorKey(story: ResearchReplyStory): string {
  const latest = latestClarification(story)
  return `${story.evidenceId}:${story.clarifyTargetMessageId ?? ''}:${latest?.id ?? ''}:${latest?.rejectedAt ?? ''}`
}

function saveBlockedReason(text: string, unchanged: boolean): string | null {
  if (!text.trim()) return 'Enter a clarification question.'
  return unchanged ? 'No changes to save.' : null
}

function reviewBlockedReason(current: ResearchClarificationDraft | undefined, unchanged: boolean): string | null {
  if (!current || !unchanged) return 'Save a clarification version before marking it reviewed.'
  return current.review && !current.review.invalidatedAt ? 'This version is already reviewed locally.' : null
}

type ClarificationOperation = 'save' | 'review' | 'reject'

/** What an operation works on: the newest version, the one that still counts, the message it answers, and the text as it is typed. */
interface ClarificationState {
  latest: ResearchClarificationDraft | undefined
  current: ResearchClarificationDraft | undefined
  targetMessageId: ResearchReplyStory['clarifyTargetMessageId']
  text: string
}

async function carryOut(operation: ClarificationOperation, study: ResearchStudy, thread: ResearchLinkedThreadStatus, { latest, current, targetMessageId, text }: ClarificationState): Promise<void> {
  const ref = { productId: study.productId, studyId: study.id }
  if (operation === 'save' && targetMessageId) {
    await call('research.clarifications.save', { ...ref, linkedThreadId: thread.id, targetMessageId, expectedDraftId: latest?.id ?? null, text })
  }
  if (operation === 'review' && current) await call('research.clarifications.review', { ...ref, clarificationId: current.id })
  if (operation === 'reject' && latest) await call('research.clarifications.reject', { ...ref, clarificationId: latest.id })
}

/** The newest version while it still counts: not rejected, and the message it answers is still there. */
function currentClarification(latest: ResearchClarificationDraft | undefined): ResearchClarificationDraft | undefined {
  return latest && !latest.rejectedAt && latest.targetActive ? latest : undefined
}

export function useClarificationDraft({ study, thread, story, suggestion, reload }: ClarificationEditorProps) {
  const latest = latestClarification(story)
  const current = currentClarification(latest)
  const [text, setText] = useState(current?.text ?? thread.clarificationSuggestion ?? suggestion)
  const unchanged = !!current && current.text === text.trim()

  const [invoke, action] = useAction(async (operation: ClarificationOperation) => {
    const targetMessageId = story.clarifyTargetMessageId
    if (operation === 'save' && !targetMessageId) return
    await carryOut(operation, study, thread, { latest, current, targetMessageId, text })
    reload()
  })

  return {
    latest, text, setText,
    /** The saved version is not what is typed now. */
    edited: !!current && !unchanged,
    saveReason: saveBlockedReason(text, unchanged),
    reviewReason: reviewBlockedReason(current, unchanged),
    invoke, busy: action.busy, error: action.error
  }
}

export type ClarificationDraft = ReturnType<typeof useClarificationDraft>
