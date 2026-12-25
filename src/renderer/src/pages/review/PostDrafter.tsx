import { useId } from 'react'
import type { Id } from '../../../../shared/types'
import { AiProgressPanel } from '../../AiProgress'
import type { Blocked } from '../../assist/block'
import { Button, ErrorNote, Hint } from '../../ui'
import { FoundSources } from './FoundSources'
import { showPostHelper } from './post-draft'
import { WRITING_FROM_IDEA } from './quick/studio-write'
import { post, usePostWriting, type PostDrafterProps, type Skipped } from './usePostWriting'
import '../../assist/assist.css'

type Writing = ReturnType<typeof usePostWriting>

/** Says why the AI's post was not used; `typed` is what it says when the owner wrote something meanwhile. */
function SkippedNote({ skipped, typed }: { skipped: Skipped | null; typed: string }) {
  if (!skipped) return null
  return (
    <p className="hint" role="status" data-testid="post-drafter-skipped">
      {skipped === 'channel' ? 'You changed the channel while the AI was working, so its post was not used. Ask again to get it.' : typed}
    </p>
  )
}

/** The line that says what the post is about, with the button that has it written. */
function AboutField({ id, writing }: { id: string; writing: Writing }) {
  const { about, setAbout, blocked, run, state, off } = writing
  return (
    <>
      <div className="field-head">
        <label className="field-label" htmlFor={id}>
          What is it about?
        </label>
        <Button variant="secondary" icon="sparkles" onClick={run} disabled={off} aria-describedby={blocked ? `${id}-blocked` : undefined} data-testid="post-drafter-ai">
          {state.busy ? 'Thinking…' : 'Draft with AI'}
        </Button>
      </div>
      <input
        id={id}
        className="input"
        value={about}
        onChange={(e) => setAbout(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== 'Enter') return
          e.preventDefault()
          if (!off) run()
        }}
        disabled={state.busy}
        maxLength={1000}
        placeholder="Optional: for example, how the chart is built"
        data-testid="post-drafter-about"
      />
      <span className="hint">The AI writes the title and the text from your approved product knowledge and the channel's rules. You read and change them before you save.</span>
      {blocked && <BlockedHint id={`${id}-blocked`} blocked={blocked} />}
    </>
  )
}

function BlockedHint({ id, blocked }: { id: string; blocked: Blocked }) {
  return (
    <Hint tone="warn" id={id} data-testid="post-drafter-blocked">
      {blocked.text} <a href={blocked.fix.href}>{blocked.fix.label}</a>
    </Hint>
  )
}

/** The AI at work, and how it failed. A post from the Studio was not asked for by a press, so it says that it is being written and offers "Try again". */
function WritingState({ writing, channelId, fromStudio }: { writing: Writing; channelId: Id; fromStudio: boolean }) {
  const { state, blocked, run } = writing
  return (
    <>
      {fromStudio && state.busy && (
        <p className="hint" role="status" data-testid="post-drafter-writing">
          {WRITING_FROM_IDEA}
        </p>
      )}
      {state.busy && <AiProgressPanel subject={channelId} />}
      <ErrorNote error={state.error} />
      {fromStudio && state.error && !state.busy && (
        <Button variant="secondary" onClick={run} disabled={blocked !== null} data-testid="post-drafter-retry">
          Try again
        </Button>
      )}
    </>
  )
}

function UndoNote({ onUndo }: { onUndo: () => void }) {
  return (
    <div className="ai-undo" role="status" data-testid="post-drafter-undo-note">
      <span className="hint">The AI wrote this title and text. Check them before you save.</span>
      <Button variant="quiet" onClick={onUndo} data-testid="post-drafter-undo">
        Undo
      </Button>
    </div>
  )
}

/**
 * "Draft with AI" for a new publication: the owner says in a few words what it is about (or nothing), and the AI writes the title and
 * the text from the approved product knowledge and the channel's rules. Both go into the form, never into storage: the owner reads
 * them, changes them and saves the draft. "Undo" empties them again while the owner has not typed over them. The AI control is never
 * the filled button (V-10). `startAbout` is what the line starts with when the form was opened for an idea of the Studio.
 *
 * In a form opened from the Studio (`studio`) the helper writes the post once by itself, and the same call gives the suggestion of a picture or a
 * video. While it writes it says so, and a failure is shown with "Try again": the form is never empty without a sign.
 */
export function PostDrafter(props: PostDrafterProps) {
  const id = useId()
  const writing = usePostWriting(props)
  const { applied, skipped, found, root, undoable, undo } = writing
  if (!showPostHelper(post(props.form), applied)) {
    // The owner has written something of their own: the helper steps aside (its button would write over it), but it still says why its post was not used.
    return (
      <>
        <SkippedNote skipped={skipped} typed="You typed while the AI was working, so its post was not used. Clear the title and the text to ask again." />
        {/* What the AI found stays while its post is on the screen, also after the owner has started to change it. */}
        <FoundSources sources={found} />
      </>
    )
  }

  return (
    <div className="field ai-field" ref={root} data-testid="post-drafter">
      <AboutField id={id} writing={writing} />
      <WritingState writing={writing} channelId={props.channelId} fromStudio={Boolean(props.studio)} />
      <SkippedNote skipped={skipped} typed="The AI's post was not used. Ask again to get it." />
      {undoable && <UndoNote onUndo={undo} />}
      <FoundSources sources={found} />
    </div>
  )
}
