import { useEffect, useId, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import type { DraftSource, Id } from '../../../../shared/types'
import { AiProgressPanel } from '../../AiProgress'
import { useAssistBlock } from '../../assist/useAssistBlock'
import { call, useAction } from '../../hooks'
import { Button, ErrorNote, Hint } from '../../ui'
import type { DraftForm } from './DraftEditor'
import { FoundSources } from './FoundSources'
import { postAnswerFate, postFormEmpty, postUndoable, showPostHelper, type PostText } from './post-draft'
import { WRITING_FROM_IDEA, startsByItself, writtenAgain, type StudioWrite } from './quick/studio-write'
import '../../assist/assist.css'

const post = (form: DraftForm): PostText => ({ title: form.title, text: form.text })

/**
 * "Draft with AI" for a new publication: the owner says in a few words what it is about (or nothing), and the AI writes the title and
 * the text from the approved product knowledge and the channel's rules. Both go into the form, never into storage: the owner reads
 * them, changes them and saves the draft. "Undo" empties them again while the owner has not typed over them. The AI control is never
 * the filled button (V-10). `startAbout` is what the line starts with when the form was opened for an idea of the Studio.
 *
 * In a form opened from the Studio (`studio`) the helper writes the post once by itself, and the same call gives the suggestion of a picture or a
 * video. While it writes it says so, and a failure is shown with "Try again": the form is never empty without a sign.
 */
export function PostDrafter({ productId, channelId, form, onChange, startAbout = '', sessionId = null, studio = null }: { productId: Id; channelId: Id; form: DraftForm; onChange: Dispatch<SetStateAction<DraftForm>>; /** The session of the Studio the form was opened from: the AI reads the text of its material. */ sessionId?: Id | null; startAbout?: string; /** Set when the form was opened from the Studio. */ studio?: StudioWrite | null }) {
  const id = useId()
  const [about, setAbout] = useState(startAbout)
  const [applied, setApplied] = useState<PostText | null>(null)
  const [skipped, setSkipped] = useState<'typed' | 'channel' | null>(null)
  // What the AI found on the web for its post (only when it searched).
  const [found, setFound] = useState<DraftSource[]>([])
  const { blocked } = useAssistBlock({ productId, needsPassport: true })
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
  // A button that is disabled while the AI works loses the focus to the page (lesson 138): give it back when the work ends.
  const root = useRef<HTMLDivElement>(null)
  const hadFocus = useRef(false)
  // The run that is starting was started by the form (a post from the Studio), not by a press.
  const byItself = useRef(false)

  const [run, state] = useAction(async () => {
    const asked = post(form)
    hadFocus.current = root.current?.contains(document.activeElement) ?? false
    setSkipped(null)
    setFound([])
    const self = byItself.current
    byItself.current = false
    const ask = () => call('drafts.refine', { field: 'post', channelId, form: asked, about: about.trim() || undefined, ...(sessionId ? { sessionId } : {}), ...(studio ? { propose: true } : {}) })
    let result: Awaited<ReturnType<typeof ask>>
    try {
      result = await ask()
    } finally {
      // The run that started by itself has ended (with an answer or an error): the form stops counting it as being written.
      if (self) latest.current.studio?.onEnded()
    }
    if (!mounted.current) {
      // The form was closed, or the channels now make the other kind of post: a post that was being written by itself is written for the fields shown now.
      if (writtenAgain({ byItself: self, shown: false, fate: null })) latest.current.studio?.onDropped()
      return
    }
    // Typing meanwhile wins, and a post written for one channel is not put into a form that now points at another (its checks were that product's).
    const fate = postAnswerFate({ ...asked, channelId }, { ...post(latest.current.form), channelId: latest.current.channelId })
    if (fate !== 'apply' || result.title === undefined || result.text === undefined) {
      if (writtenAgain({ byItself: self, shown: true, fate })) latest.current.studio?.onDropped()
      else setSkipped(fate === 'channel' ? 'channel' : 'typed')
      return
    }
    onChange((current) => ({ ...current, title: result.title as string, text: result.text as string }))
    setApplied({ title: result.title, text: result.text })
    setFound(result.sources ?? [])
    if (result.suggestion) latest.current.studio?.onSuggestion(result.suggestion)
  })

  useEffect(() => {
    if (state.busy || !hadFocus.current) return
    hadFocus.current = false
    if (document.activeElement === document.body) root.current?.querySelector<HTMLButtonElement>('.ai-undo button, .field-head button:not(:disabled)')?.focus()
  }, [state.busy])

  const undoable = postUndoable(post(form), applied)
  // The form has just come from the Studio: the post is written without a press, once.
  const starts = startsByItself({ auto: studio?.auto === true, off: blocked !== null || state.busy || undoable, empty: postFormEmpty(post(form)) })
  useEffect(() => {
    if (!starts) return
    studio?.onStarted()
    byItself.current = true
    void run()
  }, [starts])
  if (!showPostHelper(post(form), applied)) {
    // The owner has written something of their own: the helper steps aside (its button would write over it), but it still says why its post was not used.
    return (
      <>
        {skipped && (
          <p className="hint" role="status" data-testid="post-drafter-skipped">
          {skipped === 'channel' ? 'You changed the channel while the AI was working, so its post was not used. Ask again to get it.' : 'You typed while the AI was working, so its post was not used. Clear the title and the text to ask again.'}
          </p>
        )}
        {/* What the AI found stays while its post is on the screen, also after the owner has started to change it. */}
        <FoundSources sources={found} />
      </>
    )
  }

  return (
    <div className="field ai-field" ref={root} data-testid="post-drafter">
      <div className="field-head">
        <label className="field-label" htmlFor={id}>
          What is it about?
        </label>
        <Button
          variant="secondary"
          icon="sparkles"
          onClick={() => void run()}
          disabled={blocked !== null || state.busy || undoable}
          aria-describedby={blocked ? `${id}-blocked` : undefined}
          data-testid="post-drafter-ai"
        >
          {state.busy ? 'Thinking…' : 'Draft with AI'}
        </Button>
      </div>
      <input
        id={id}
        className="input"
        value={about}
        onChange={(e) => setAbout(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            if (!blocked && !state.busy && !undoable) void run()
          }
        }}
        disabled={state.busy}
        maxLength={1000}
        placeholder="Optional: for example, how the chart is built"
        data-testid="post-drafter-about"
      />
      <span className="hint">The AI writes the title and the text from your approved product knowledge and the channel's rules. You read and change them before you save.</span>
      {blocked && (
        <Hint tone="warn" id={`${id}-blocked`} data-testid="post-drafter-blocked">
          {blocked.text} <a href={blocked.fix.href}>{blocked.fix.label}</a>
        </Hint>
      )}
      {studio && state.busy && (
        <p className="hint" role="status" data-testid="post-drafter-writing">
          {WRITING_FROM_IDEA}
        </p>
      )}
      {state.busy && <AiProgressPanel subject={channelId} />}
      <ErrorNote error={state.error} />
      {studio && state.error && !state.busy && (
        <Button variant="secondary" onClick={() => void run()} disabled={blocked !== null} data-testid="post-drafter-retry">
          Try again
        </Button>
      )}
      {skipped && (
        <p className="hint" role="status" data-testid="post-drafter-skipped">
          {skipped === 'channel' ? 'You changed the channel while the AI was working, so its post was not used. Ask again to get it.' : "The AI's post was not used. Ask again to get it."}
        </p>
      )}
      {undoable && (
        <div className="ai-undo" role="status" data-testid="post-drafter-undo-note">
          <span className="hint">The AI wrote this title and text. Check them before you save.</span>
          <Button
            variant="quiet"
            onClick={() => {
              onChange((current) => ({ ...current, title: '', text: '' }))
              setApplied(null)
              setFound([])
            }}
            data-testid="post-drafter-undo"
          >
            Undo
          </Button>
        </div>
      )}
      <FoundSources sources={found} />
    </div>
  )
}
