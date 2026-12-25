// What the editor of a draft holds beside its form: how the channel sends, the part of the text that is selected, and the AI's help of its fields.

import { useEffect, useRef, useState } from 'react'
import type { Blocked } from '../../assist/block'
import { useAssistBlock } from '../../assist/useAssistBlock'
import type { AskRequest } from '../../assist/AiField'
import { call } from '../../hooks'
import type { DraftForm } from './draft-form'
import type { DraftAi, DraftEditorProps } from './DraftEditor'
import { foundForAnswer, keepFound, type FoundFor } from './found-sources'
import { usePostEditor } from './PostEditorParts'
import type { Range } from './section-assist'
import { useReplyPrice, useSendWays } from './send-ways'

/** The AI beside the title and the text of one draft. */
export interface DraftHelp {
  askFor: (field: 'title' | 'text') => (request: AskRequest) => Promise<string>
  /** The answer for the text arrived; `applied`: it was put into the field. */
  onTextSettled: (applied: boolean) => void
  blocked: Blocked | null
  /** The item or the channel the draft is for: an answer asked for another one is dropped. */
  target: string
  /** Tells one saved draft from another: with another draft in the editor the help of its fields starts anew. */
  draftKey: string
}

/** Asks the AI for the title or the text of the draft, and keeps the pages it found for the text. */
function useDraftAsking(form: DraftForm, ai: DraftAi | undefined) {
  // What the AI found on the web for the last text it wrote (only when it searched): shown under the text while that text is the one in the field, and gone
  // when the text changes by any hand (the owner types, a tool of the toolbar, Undo): `keepFound` says what stays, and what went does not come back.
  const [found, setFound] = useState<FoundFor | null>(null)
  const foundNow = useRef<FoundFor | null>(null)
  useEffect(() => {
    setFound((current) => keepFound(current, form.text))
  }, [form.text])
  // The AI is asked for one field of the draft as the editor holds it now; nothing is stored, the owner saves the draft.
  const askFor: DraftHelp['askFor'] = (field) => async ({ instruction }) => {
    if (field === 'text') {
      foundNow.current = null
      setFound(null)
    }
    const result = await call('drafts.refine', { field, opportunityId: ai?.opportunityId, channelId: ai?.channelId, form: { title: form.title, text: form.text }, instruction })
    const text = result[field]
    if (text === undefined) throw new Error('The AI did not return a text. Try again.')
    if (field === 'text') foundNow.current = foundForAnswer(text, result.sources)
    return text
  }
  const onTextSettled = (applied: boolean): void => setFound(applied ? foundNow.current : null)
  return { askFor, onTextSettled, sources: keepFound(found, form.text)?.sources ?? [] }
}

export function useDraftEditor({ form, onChange, withTitle, draft, ai, post, replyOn }: DraftEditorProps) {
  const ways = useSendWays(post?.waysOf)
  const replyPrice = useReplyPrice(replyOn)
  const editor = usePostEditor(form, onChange, post?.productId ?? '')
  // Set only when the draft is written in the post editor.
  const inPost = withTitle ? post : undefined
  // The part of the text that is selected, for "Change a part" (the AI changes only that part).
  const [picked, setPicked] = useState<Range | null>(null)
  // One editor per open card, so only "is an engine chosen" is asked here; the refusal after a press says why an engine cannot work.
  const { blocked } = useAssistBlock({ engineReady: false })
  const { sources, ...asking } = useDraftAsking(form, ai)
  const help: DraftHelp | null = ai ? { ...asking, blocked, target: ai.opportunityId ?? ai.channelId ?? '', draftKey: draft?.id ?? 'new' } : null
  // Anything done to a post in the editor makes it a Markdown post (DEC-030); a reply stays as it was.
  const set = (patch: Partial<DraftForm>): void => onChange((current) => ({ ...current, ...patch, ...(inPost ? { markup: 'markdown' as const } : {}) }))
  return { inPost, ways, replyPrice, editor, picked, setPicked, blocked, help, sources, set }
}
