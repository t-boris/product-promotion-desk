import { useEffect, useRef, useState } from 'react'
import type { PostFormInfo } from '../../../../shared/api'
import type { Id } from '../../../../shared/types'
import type { Blocked } from '../../assist/block'
import { call, useAction } from '../../hooks'

/** What the AI proposes a flair from, and what may stop it: the post as the editor holds it now. */
export interface FlairPost {
  value: string | null
  title: string
  text: string
  disabled: boolean
  blocked: Blocked | null
}

/** What stands on the screen of the AI's work on the flair: the one it chose, that it found none, and the question while it runs. */
export interface FlairProposal {
  proposed: string | null
  none: boolean
  busy: boolean
  error: string | null
  propose: () => void
  /** The owner chose for themselves: nothing is said of the AI's answer any more. */
  forget: () => void
}

/** The community refuses a post without a flair, and its flairs could be read. */
const asksForFlair = (form: PostFormInfo): boolean => form.supported && form.problem === null && form.flairRequired && form.flairs.length > 0

/** A post that has no flair yet and is written far enough for the AI to read it. */
const readyToRead = (post: FlairPost): boolean => post.value === null && !post.disabled && post.blocked === null && post.title.trim() !== '' && post.text.trim() !== ''

/** Whether the owner may ask the AI for a flair: there are flairs to choose from, and some words of the post to read. */
export const canAskFor = (post: FlairPost, form: PostFormInfo): boolean =>
  !post.disabled && post.blocked === null && form.flairs.length > 0 && (post.title.trim() !== '' || post.text.trim() !== '')

/** The flair the AI proposes for the post: asked once by itself when the community requires one, and whenever the owner presses. */
export function useFlairProposal({ channelId, post, form, onChange }: { channelId: Id; post: FlairPost; form: PostFormInfo | undefined; onChange: (flair: string | null) => void }): FlairProposal {
  const [proposed, setProposed] = useState<string | null>(null)
  const [none, setNone] = useState(false)
  const latest = useRef(post)
  latest.current = post

  const [propose, state] = useAction(async () => {
    const before = latest.current.value
    setNone(false)
    const answer = await call('drafts.suggestFlair', { channelId, title: latest.current.title, text: latest.current.text })
    // The owner chose one meanwhile: their choice stands, the AI's answer is not put over it.
    if (latest.current.value !== before) return
    if (answer.flair === null) setNone(true)
    else {
      setProposed(answer.flair)
      onChange(answer.flair)
    }
  })

  // The first time the line shows for a community that requires a flair and the post has none: the AI proposes, like everything else in the editor. Once; a
  // post the owner is still writing is not read half-written.
  const decided = useRef(false)
  useEffect(() => {
    if (!form || decided.current) return
    decided.current = true
    if (asksForFlair(form) && readyToRead(latest.current)) void propose()
  }, [form])

  return {
    proposed,
    none,
    busy: state.busy,
    error: state.error,
    propose: () => void propose(),
    forget: () => {
      setProposed(null)
      setNone(false)
    }
  }
}
