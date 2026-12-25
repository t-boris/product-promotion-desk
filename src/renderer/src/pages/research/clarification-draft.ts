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

export function useClarificationDraft({ study, thread, story, suggestion, reload }: ClarificationEditorProps) {
  const ref = { productId: study.productId, studyId: study.id }
  const latest = latestClarification(story)
  const current = latest && !latest.rejectedAt && latest.targetActive ? latest : undefined
  const [text, setText] = useState(current?.text ?? thread.clarificationSuggestion ?? suggestion)
  const unchanged = !!current && current.text === text.trim()

  const [invoke, action] = useAction(async (operation: 'save' | 'review' | 'reject') => {
    if (operation === 'save') {
      if (!story.clarifyTargetMessageId) return
      await call('research.clarifications.save', {
        ...ref,
        linkedThreadId: thread.id,
        targetMessageId: story.clarifyTargetMessageId,
        expectedDraftId: latest?.id ?? null,
        text
      })
    } else if (operation === 'review' && current) {
      await call('research.clarifications.review', { ...ref, clarificationId: current.id })
    } else if (operation === 'reject' && latest) {
      await call('research.clarifications.reject', { ...ref, clarificationId: latest.id })
    }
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
