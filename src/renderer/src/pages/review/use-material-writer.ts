import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import type { ComposeResult, DraftSource, Id, PostLength } from '../../../../shared/types'
import { call, useAction } from '../../hooks'
import type { DraftForm } from './DraftEditor'
import { postAnswerFate, type PostText } from './post-draft'
import type { Material } from './use-material'

/** The two fields of the form the helper writes. */
export const postOf = (form: DraftForm): PostText => ({ title: form.title, text: form.text })

/** What the owner asks for: the material, their own words about the post, and how long it is. */
export interface MaterialWish {
  material: Material
  brief: string
  length: PostLength
}

/** The AI's writing of the post, and what stands on the screen after it. */
export interface MaterialWriter {
  busy: boolean
  error: string | null
  /** What the AI put into the form, while it can still be taken back. */
  applied: PostText | null
  /** Why the AI's post was not used, when it was not. */
  skipped: 'typed' | 'channel' | null
  notes: readonly string[]
  found: readonly DraftSource[]
  write: () => void
  undo: () => void
}

/** Writes the post from the material into the form, and takes it out again. */
export function useMaterialWriter({ channelId, form, onChange, wish }: { channelId: Id; form: DraftForm; onChange: Dispatch<SetStateAction<DraftForm>>; wish: MaterialWish }): MaterialWriter {
  const [applied, setApplied] = useState<PostText | null>(null)
  const [skipped, setSkipped] = useState<'typed' | 'channel' | null>(null)
  const [notes, setNotes] = useState<string[]>([])
  const [found, setFound] = useState<DraftSource[]>([])
  const latest = useRef({ form, channelId })
  latest.current = { form, channelId }
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  const [write, state] = useAction(async () => {
    const asked = postOf(form)
    setSkipped(null)
    setNotes([])
    setFound([])
    const { material, brief, length } = wish
    const result: ComposeResult = await call('drafts.compose', { channelId, material: [...material.paths], exclude: [...material.excluded], brief: brief.trim() || undefined, length, form: asked })
    if (!mounted.current) return
    // Typing meanwhile wins, and a post made for one channel is not put into a form that now points at another (its checks were that product's).
    const fate = postAnswerFate({ ...asked, channelId }, { ...postOf(latest.current.form), channelId: latest.current.channelId })
    if (fate !== 'apply') {
      setSkipped(fate)
      return
    }
    onChange((current) => ({ ...current, title: result.title, text: result.text, attachments: result.attachments, markup: 'markdown' }))
    setApplied({ title: result.title, text: result.text })
    setNotes(result.notes)
    setFound(result.sources ?? [])
  })

  const undo = (): void => {
    onChange((current) => ({ ...current, title: '', text: '', attachments: [] }))
    setApplied(null)
    setNotes([])
    setFound([])
  }
  return { busy: state.busy, error: state.error, applied, skipped, notes, found, write: () => void write(), undo }
}
