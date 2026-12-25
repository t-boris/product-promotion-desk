import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import type { Id, SectionEditResult, SectionQuick } from '../../../../shared/types'
import { call, useAction } from '../../hooks'
import type { DraftForm } from './DraftEditor'
import type { PostEditorState } from './PostEditorParts'
import { applyProposal, type Asked, type Range } from './section-assist'

/** What the AI made of the selected part, and the text it was asked about. */
export interface Proposal {
  asked: Asked
  result: SectionEditResult
}

export interface SectionChangeInput {
  form: DraftForm
  /** A state setter: a change is applied to the form as it is then, never to the one a slow answer was asked from (lesson 84). */
  onChange: Dispatch<SetStateAction<DraftForm>>
  ai: { opportunityId?: Id; channelId?: Id }
  /** The part of the text that is selected now, or null. */
  range: Range | null
  /** Told which part is selected after the new part is in (the text box reports only what the owner selects by hand). */
  onPick: (range: Range) => void
  editor: PostEditorState
}

export interface SectionChange {
  wish: string
  setWish: (wish: string) => void
  proposal: Proposal | null
  /** The last answer was not used: the text changed while the AI was working. */
  skipped: boolean
  busy: boolean
  error: string | null
  /** Asks for a new version of the selected part: by a quick word, or by the wish when there is none. */
  ask: (quick: SectionQuick | undefined) => void
  /** Puts the new part in place of the old one. */
  use: () => void
  /** Drops the new part. */
  keep: () => void
}

/** One change of a part of the text, from the question to the AI to the new part in the form. */
export function useSectionChange({ form, onChange, ai, range, onPick, editor }: SectionChangeInput): SectionChange {
  const [wish, setWish] = useState('')
  const [proposal, setProposal] = useState<Proposal | null>(null)
  const [skipped, setSkipped] = useState(false)
  const latest = useRef(form)
  latest.current = form
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  // A proposal that no longer fits the text (the owner typed, a mark was applied, the text was undone) is gone: it would land in the wrong place.
  useEffect(() => {
    setProposal((current) => (current && current.asked.text !== form.text ? null : current))
  }, [form.text])

  const [ask, state] = useAction(async (quick: SectionQuick | undefined) => {
    if (!range) return
    const asked: Asked = { text: form.text, title: form.title }
    setSkipped(false)
    setProposal(null)
    const instruction = wish.trim() || undefined
    const result = await call('drafts.editSection', { opportunityId: ai.opportunityId, channelId: ai.channelId, form: { title: form.title, text: form.text }, start: range.start, end: range.end, quick, instruction })
    if (!mounted.current) return
    // Typing meanwhile wins: the answer was made for the text as it was.
    if (latest.current.text === asked.text) setProposal({ asked, result })
    else setSkipped(true)
  })

  const use = (): void => {
    if (!proposal) return
    const done = applyProposal({ text: latest.current.text, title: latest.current.title }, proposal.asked, proposal.result)
    if (!done) {
      setProposal(null)
      setSkipped(true)
      return
    }
    // The new part is selected once it is in, so the owner sees where it landed and can change it again.
    editor.select(done.range)
    onPick(done.range)
    onChange((current) => ({ ...current, text: done.text, markup: 'markdown' }))
    setProposal(null)
    setWish('')
  }

  return { wish, setWish, proposal, skipped, busy: state.busy, error: state.error, ask: (quick) => void ask(quick), use, keep: () => setProposal(null) }
}
