import { useId } from 'react'
import { QUICK_WISH_MAX } from '../../../../../../shared/quick-ai'
import { skippedNote } from '../../../../assist/field-logic'
import { useAssistBlock } from '../../../../assist/useAssistBlock'
import { Button, ErrorNote } from '../../../../ui'
import { WRITING_FROM_IDEA } from '../studio-write'
import { captionAction, captionBlockedReason } from './caption-logic'
import { AngleNote, isStopped, onEnter, StatusLine, StopNote, stopNoteId } from './help-parts'
import type { QuickCaptionAiProps } from './types'
import { useCaptionRun, useStudioStart, useWish, type Wish } from './use-caption-run'
import '../../../../assist/assist.css'
import './quick-ai.css'

/** What to change in a filled caption, in the owner's words; it may be left empty. */
function CaptionWish({ wish, off, onRun }: { wish: Wish; off: boolean; onRun: () => void }) {
  return (
    <div className="ai-wish" data-testid="quick-caption-ai-wish">
      <input
        className="input"
        value={wish.text}
        onChange={(e) => wish.setText(e.target.value)}
        onKeyDown={onEnter(() => {
          if (!off) onRun()
        })}
        maxLength={QUICK_WISH_MAX}
        placeholder="What to change? For example: shorter, friendlier (optional)"
        aria-label="What to change in the caption"
        data-testid="quick-caption-ai-wish-input"
      />
      <Button onClick={onRun} disabled={off} data-testid="quick-caption-ai-wish-run">
        Improve
      </Button>
      <Button variant="quiet" onClick={() => wish.setOpen(false)}>
        Cancel
      </Button>
    </div>
  )
}

/** How the run goes. A post from the Studio is written without a press, so it says that it is being written, and a failure has its "Try again". */
function CaptionRunNotes({ fromStudio, busy, error, off, onRetry }: { fromStudio: boolean; busy: boolean; error: string | null; off: boolean; onRetry: () => void }) {
  return (
    <>
      {fromStudio && busy && <StatusLine testId="quick-caption-ai-writing">{WRITING_FROM_IDEA}</StatusLine>}
      <ErrorNote error={error} />
      {fromStudio && error && !busy && (
        <Button variant="secondary" onClick={onRetry} disabled={off} data-testid="quick-caption-ai-retry">
          Try again
        </Button>
      )}
    </>
  )
}

function CaptionUndo({ onUndo }: { onUndo: () => void }) {
  return (
    <div className="ai-undo" role="status" data-testid="quick-caption-ai-undo-note">
      <span className="hint">The AI wrote this caption. Check it before you save.</span>
      <Button variant="quiet" onClick={onUndo} data-testid="quick-caption-ai-undo">
        Undo
      </Button>
    </div>
  )
}

/** What became of the answer: it was not put in, with why, or it is in the caption and can be undone. */
function CaptionOutcome({ skipped, applied, onUndo }: Pick<ReturnType<typeof useCaptionRun>, 'skipped' | 'applied'> & { onUndo: (before: string) => void }) {
  return (
    <>
      {skipped && <StatusLine testId="quick-caption-ai-skipped">{skippedNote(skipped)}</StatusLine>}
      {applied && <CaptionUndo onUndo={() => onUndo(applied.before)} />}
    </>
  )
}

/**
 * The AI beside the caption's label (REQ-004): "Write with AI" writes an empty caption, "Improve with AI" rewrites a filled one (the owner can say what
 * to change). It writes for the platform's own form and from the approved product knowledge; an angle the owner chose from the trends steers it, and
 * is said here so the owner sees what the AI was told. The text goes into the caption, never into storage: the owner reads it and saves the post.
 * "Undo" puts back what was there, for as long as the owner has not typed over the AI's text; an answer that arrives after the owner typed is dropped.
 * The picture has its own help: this one never touches the card. The control is never the filled button.
 *
 * In a form opened from the Studio (`studio`) the help writes the whole post once by itself: the caption, the card's headline and the suggestion of
 * a picture, a video or a carousel (with its slides) come from the one call. While it writes it says so, and a failure is shown with "Try again": the form is never empty
 * without a sign.
 */
export function QuickCaptionAi(props: QuickCaptionAiProps) {
  const { productId, platform, caption, angle, disabled, onCaption, studio } = props
  const id = useId()
  const wish = useWish()
  const { blocked } = useAssistBlock({ productId, needsPassport: true, engineReady: false })
  const { root, run, busy, error, applied, forgetApplied, skipped } = useCaptionRun(props, wish)
  const stop = { blocked, reason: captionBlockedReason(platform) }
  const action = captionAction(caption)
  const improves = action.kind === 'improve'
  const off = isStopped(stop) || busy || disabled
  useStudioStart(studio, { off, empty: caption.trim() === '' }, (byItself) => void run(byItself))

  const start = (): void => {
    if (improves) wish.setOpen((open) => !open)
    else void run()
  }
  const undo = (before: string): void => {
    onCaption(before)
    forgetApplied()
  }
  return (
    <div className="quick-ai quick-ai-caption" ref={root} data-testid="quick-caption-ai">
      <Button variant="secondary" icon="sparkles" className="quick-ai-btn" onClick={start} disabled={off} aria-expanded={improves ? wish.open : undefined} aria-describedby={stopNoteId(id, stop)} data-testid="quick-caption-ai-button">
        {busy ? 'Thinking…' : action.label}
      </Button>
      <div className="quick-ai-more">
        {wish.open && !busy && <CaptionWish wish={wish} off={off} onRun={() => void run()} />}
        <AngleNote angle={angle} testId="quick-caption-ai-angle" />
        <StopNote id={id} stop={stop} testId="quick-caption-ai" />
        <CaptionRunNotes fromStudio={Boolean(studio) && !improves} busy={busy} error={error} off={off} onRetry={() => void run()} />
        <CaptionOutcome skipped={skipped} applied={applied} onUndo={undo} />
      </div>
    </div>
  )
}
