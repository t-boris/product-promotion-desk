// The run of "Draft with AI" for a whole post: when it starts, what is asked, and what becomes of the answer.

import { useEffect, useRef, useState, type Dispatch, type RefObject, type SetStateAction } from 'react'
import type { DraftHelpResult, DraftSource, Id } from '../../../../shared/types'
import { useAssistBlock } from '../../assist/useAssistBlock'
import { call, useAction } from '../../hooks'
import type { DraftForm } from './DraftEditor'
import { postAnswerFate, postFormEmpty, postUndoable, type PostText } from './post-draft'
import { startsByItself, writtenAgain, type StudioWrite } from './quick/studio-write'

export interface PostDrafterProps {
  productId: Id
  channelId: Id
  form: DraftForm
  onChange: Dispatch<SetStateAction<DraftForm>>
  /** The session of the Studio the form was opened from: the AI reads the text of its material. */
  sessionId?: Id | null
  startAbout?: string
  /** Set when the form was opened from the Studio. */
  studio?: StudioWrite | null
}

/** Why the AI's post was not used: the owner typed meanwhile, or the form points at another channel now. */
export type Skipped = 'typed' | 'channel'

export const post = (form: DraftForm): PostText => ({ title: form.title, text: form.text })

/** What became of the AI's post: put into the form (and undone), or not used and why. */
function usePostAnswer({ form, channelId, onChange, studio = null }: PostDrafterProps) {
  const [applied, setApplied] = useState<PostText | null>(null)
  const [skipped, setSkipped] = useState<Skipped | null>(null)
  // What the AI found on the web for its post (only when it searched).
  const [found, setFound] = useState<DraftSource[]>([])
  // The form as it is when the answer arrives: the owner may type while the AI works, and the form may be closed meanwhile.
  const latest = useRef({ form, channelId, studio })
  latest.current = { form, channelId, studio }
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  const put = (written: PostText, { sources, suggestion }: DraftHelpResult): void => {
    onChange((current) => ({ ...current, ...written }))
    setApplied(written)
    setFound(sources ?? [])
    if (suggestion) latest.current.studio?.onSuggestion(suggestion)
  }
  const take = (asked: PostText & { channelId: Id }, byItself: boolean, result: DraftHelpResult): void => {
    if (!mounted.current) {
      // The form was closed, or the channels now make the other kind of post: a post that was being written by itself is written for the fields shown now.
      if (writtenAgain({ byItself, shown: false, fate: null })) latest.current.studio?.onDropped()
      return
    }
    // Typing meanwhile wins, and a post written for one channel is not put into a form that now points at another (its checks were that product's).
    const fate = postAnswerFate(asked, { ...post(latest.current.form), channelId: latest.current.channelId })
    const { title, text } = result
    if (fate === 'apply' && title !== undefined && text !== undefined) put({ title, text }, result)
    else if (writtenAgain({ byItself, shown: true, fate })) latest.current.studio?.onDropped()
    else setSkipped(fate === 'channel' ? 'channel' : 'typed')
  }
  const forget = (): void => {
    setSkipped(null)
    setFound([])
  }
  const undo = (): void => {
    onChange((current) => ({ ...current, title: '', text: '' }))
    setApplied(null)
    setFound([])
  }
  return { applied, skipped, found, latest, take, forget, undo }
}

/** A button that is disabled while the AI works loses the focus to the page (lesson 138): give it back when the work ends. */
function useFocusBack(root: RefObject<HTMLDivElement | null>, hadFocus: RefObject<boolean>, busy: boolean): void {
  useEffect(() => {
    if (busy || !hadFocus.current) return
    hadFocus.current = false
    if (document.activeElement === document.body) root.current?.querySelector<HTMLButtonElement>('.ai-undo button, .field-head button:not(:disabled)')?.focus()
  }, [busy])
}

export function usePostWriting(props: PostDrafterProps) {
  const { productId, channelId, form, startAbout = '', sessionId = null, studio = null } = props
  const [about, setAbout] = useState(startAbout)
  const { blocked } = useAssistBlock({ productId, needsPassport: true })
  const { latest, take, forget, ...answer } = usePostAnswer(props)
  const root = useRef<HTMLDivElement>(null)
  const hadFocus = useRef(false)
  // The run that is starting was started by the form (a post from the Studio), not by a press.
  const byItself = useRef(false)

  const ask = (asked: PostText): Promise<DraftHelpResult> =>
    call('drafts.refine', { field: 'post', channelId, form: asked, about: about.trim() || undefined, ...(sessionId ? { sessionId } : {}), ...(studio ? { propose: true } : {}) })
  const [run, state] = useAction(async () => {
    const asked = post(form)
    hadFocus.current = root.current?.contains(document.activeElement) ?? false
    forget()
    const self = byItself.current
    byItself.current = false
    let result: DraftHelpResult
    try {
      result = await ask(asked)
    } finally {
      // The run that started by itself has ended (with an answer or an error): the form stops counting it as being written.
      if (self) latest.current.studio?.onEnded()
    }
    take({ ...asked, channelId }, self, result)
  })
  useFocusBack(root, hadFocus, state.busy)

  const undoable = postUndoable(post(form), answer.applied)
  // Nothing may be asked for now: the help is blocked, it is at work, or its last post is still in the form as it was written.
  const off = blocked !== null || state.busy || undoable
  // The form has just come from the Studio: the post is written without a press, once.
  const starts = startsByItself({ auto: studio?.auto === true, off, empty: postFormEmpty(post(form)) })
  useEffect(() => {
    if (!starts) return
    studio?.onStarted()
    byItself.current = true
    void run()
  }, [starts])

  return { ...answer, about, setAbout, blocked, root, run: () => void run(), state, undoable, off }
}
