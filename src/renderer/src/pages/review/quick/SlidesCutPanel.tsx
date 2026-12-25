import { Button, ErrorNote, Hint } from '../../../ui'
import { CUT_LABEL } from './slides-cut-logic'
import type { SlidesCut } from './use-slides-cut'

interface Props {
  /** The id the ids of the reasons are made from. */
  id: string
  cut: SlidesCut
  disabled: boolean
}

/** The id of the line that says why the button is off, when one does. */
function reasonIdOf(id: string, cut: SlidesCut): string | undefined {
  if (cut.blocked) return `${id}-cut-blocked`
  return cut.reason ? `${id}-cut-reason` : undefined
}

/** "Cut the caption into slides with AI": the button, why it is off, and what became of the last answer. */
export function SlidesCutPanel({ id, cut, disabled }: Props) {
  return (
    <div className="quick-ai quick-ai-picture" data-testid="quick-slides-ai">
      <Button variant="secondary" icon="sparkles" className="quick-ai-btn" onClick={cut.run} disabled={cut.off} aria-describedby={reasonIdOf(id, cut)} data-testid="quick-slides-ai-button">
        {cut.busy ? 'Cutting…' : CUT_LABEL}
      </Button>
      <div className="quick-ai-more">
        <WhyOff id={id} cut={cut} />
        {cut.busy && (
          <p className="hint" role="status" data-testid="quick-slides-ai-busy">
            The AI is cutting the caption into slides. You can keep working: what you change is not written over.
          </p>
        )}
        <ErrorNote error={cut.error} />
        {cut.error && !cut.busy && (
          <Button variant="secondary" onClick={cut.run} disabled={cut.off} data-testid="quick-slides-ai-retry">
            Try again
          </Button>
        )}
        <CutAnswer cut={cut} disabled={disabled} />
      </div>
    </div>
  )
}

function WhyOff({ id, cut }: Pick<Props, 'id' | 'cut'>) {
  if (cut.blocked) {
    return (
      <Hint tone="warn" id={`${id}-cut-blocked`} data-testid="quick-slides-ai-blocked">
        {cut.blocked.text} <a href={cut.blocked.fix.href}>{cut.blocked.fix.label}</a>
      </Hint>
    )
  }
  if (!cut.reason) return null
  return (
    <Hint id={`${id}-cut-reason`} data-testid="quick-slides-ai-reason">
      {cut.reason}
    </Hint>
  )
}

/** The slides that arrived: kept aside with a way to use them, or put in with a way back. */
function CutAnswer({ cut, disabled }: Pick<Props, 'cut' | 'disabled'>) {
  return (
    <>
      {cut.held && (
        <div className="ai-undo" role="status" data-testid="quick-slides-ai-held">
          <span className="hint">{cut.held.note}</span>
          <Button variant="quiet" onClick={cut.useHeld} disabled={disabled} data-testid="quick-slides-ai-use">
            Use the AI’s slides
          </Button>
        </div>
      )}
      {cut.undoable && (
        <div className="ai-undo" role="status" data-testid="quick-slides-ai-undo-note">
          <span className="hint">The AI cut these slides from the caption. Check them before you save.</span>
          <Button variant="quiet" onClick={cut.undo} disabled={disabled} data-testid="quick-slides-ai-undo">
            Undo
          </Button>
        </div>
      )}
    </>
  )
}
