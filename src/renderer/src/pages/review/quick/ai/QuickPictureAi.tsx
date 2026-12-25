import { useId } from 'react'
import { skippedNote } from '../../../../assist/field-logic'
import { useAssistBlock } from '../../../../assist/useAssistBlock'
import { Button, ErrorNote } from '../../../../ui'
import { AngleNote, isStopped, StatusLine, StopNote, stopNoteId } from './help-parts'
import { pictureAction, pictureSkippedNote } from './picture-logic'
import type { QuickPictureAiProps } from './types'
import { usePictureRun, type UsedProposal } from './use-picture-run'
import '../../../../assist/assist.css'
import './quick-ai.css'

/** What the AI put into the picture and why, with the way back. */
function UsedNote({ used, onUndo }: { used: UsedProposal; onUndo: () => void }) {
  return (
    <div className="ai-undo" role="status" data-testid="quick-picture-ai-undo-note">
      <span className="hint" data-testid="quick-picture-ai-why">
        {used.kind === 'card' ? 'The AI changed the card.' : 'The AI wrote this description.'} {used.why}
      </span>
      <Button variant="quiet" onClick={onUndo} data-testid="quick-picture-ai-undo">
        Undo
      </Button>
    </div>
  )
}

/**
 * The AI under the picture (REQ-004): for the card it proposes the headline, the style and the colour; for an illustration it proposes the description the
 * picture will be made from. It is its own press, apart from the caption's: a caption is never rewritten here and a card never there. What it proposes
 * goes into the card or the description at once, with its reason, and "Undo" puts back what was there for as long as the owner has not changed it; an
 * answer that arrives after the owner changed the picture is dropped. A picture the owner chose is never touched: the button says so.
 */
export function QuickPictureAi(props: QuickPictureAiProps) {
  const { productId, platform, angle, disabled, source, illustrationWish } = props
  const id = useId()
  const { blocked } = useAssistBlock({ productId, needsPassport: true, engineReady: false })
  const action = pictureAction(source, platform, illustrationWish)
  const { root, run, busy, error, skipped, used, undo } = usePictureRun(props, action)
  const stop = { blocked, reason: action.ok ? null : action.hint }
  const label = action.ok ? action.label : 'Suggest a picture with AI'
  return (
    <div className="quick-ai quick-ai-picture" ref={root} data-testid="quick-picture-ai">
      <Button variant="secondary" icon="sparkles" className="quick-ai-btn" onClick={() => void run()} disabled={isStopped(stop) || busy || disabled} aria-describedby={stopNoteId(id, stop, 'hint')} data-testid="quick-picture-ai-button">
        {busy ? 'Thinking…' : label}
      </Button>
      <div className="quick-ai-more">
        <AngleNote angle={angle} testId="quick-picture-ai-angle" />
        <StopNote id={id} stop={stop} testId="quick-picture-ai" name="hint" />
        <ErrorNote error={error} />
        {skipped && <StatusLine testId="quick-picture-ai-skipped">{pictureSkippedNote(skipped) ?? skippedNote(skipped)}</StatusLine>}
        {used && <UsedNote used={used} onUndo={() => undo(used)} />}
      </div>
    </div>
  )
}
