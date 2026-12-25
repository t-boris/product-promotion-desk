import { useId } from 'react'
import { useAssistBlock } from '../../../../assist/useAssistBlock'
import { Button, ErrorNote } from '../../../../ui'
import { isStopped, StopNote, stopNoteId } from './help-parts'
import { marketerBlockedReason, pictureFacts } from './marketer-logic'
import { MarketerReadingView } from './MarketerReadingView'
import type { QuickMarketerProps } from './types'
import { useMarketer } from './use-marketer'
import '../../../../assist/assist.css'
import './quick-ai.css'

/**
 * The marketer (REQ-004, DEC-043): reads the caption and the picture against the promotion goal of the approved product knowledge, and says in short
 * what it used as the goal, whether the post serves it, what works and what to fix. It offers a better caption and a better card headline; each is
 * applied only when the owner presses it, only while the caption or the card is still what it was read from, and Undo puts back what was there. The
 * reading itself changes nothing, and when the post changes after it, the reading says it is of an earlier version.
 */
export function QuickMarketer(props: QuickMarketerProps) {
  const { productId, platform, caption, disabled, source, card, illustrationWish } = props
  const id = useId()
  const { blocked } = useAssistBlock({ productId, needsPassport: true, engineReady: false })
  const facts = pictureFacts(source, card, illustrationWish)
  const stop = { blocked, reason: marketerBlockedReason(platform, caption, facts) }
  const { root, run: check, busy, error, reading, now, suggestions } = useMarketer(props, facts)
  const label = reading ? 'Check again' : 'Check the post'
  return (
    <section className="quick-ai-panel" ref={root} aria-labelledby={`${id}-title`} data-testid="quick-marketer">
      <div className="quick-ai-panel-head">
        <span className="field-label" id={`${id}-title`}>
          Does the post serve its goal?
        </span>
        <Button variant="secondary" icon="sparkles" className="quick-ai-btn" onClick={() => void check()} disabled={isStopped(stop) || busy || disabled} aria-describedby={stopNoteId(id, stop)} data-testid="quick-marketer-check">
          {busy ? 'Reading…' : label}
        </Button>
      </div>
      <span className="hint">The AI reads the caption and the picture against the promotion goal in your approved product knowledge, and tells you what works and what to change. It changes nothing by itself.</span>
      <StopNote id={id} stop={stop} testId="quick-marketer" />
      <ErrorNote error={error} />
      {reading && <MarketerReadingView reading={reading} now={now} suggestions={suggestions} disabled={disabled} />}
    </section>
  )
}
