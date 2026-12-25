import { useId, type ReactNode } from 'react'
import { MAX_SESSION_TEXT, type SessionAsk, type StudioSessionDetail } from '../../../../shared/studio'
import type { Blocked } from '../../assist/block'
import { Button, ErrorNote, Hint } from '../../ui'
import { QUICK_ASKS, askOffReason, canSend, crossBar, isSendKey } from './workbench-view'

/** The bar of a cross, shown once an angle is ticked. `off`: the AI cannot be asked now. */
function CrossBar({ ticked, busy, off, onCross, onClear }: { ticked: number; busy: boolean; off: boolean; onCross: () => void; onClear: () => void }) {
  const cross = crossBar(ticked)
  if (!cross) return null
  return (
    <div className="studio-cross" role="region" aria-label="Cross angles" data-testid="workbench-cross">
      <Button variant="secondary" icon="sparkles" onClick={onCross} disabled={!cross.canCross || off} data-testid="workbench-cross-run">
        {cross.label}
      </Button>
      <Button variant="quiet" onClick={onClear} disabled={busy} data-testid="workbench-cross-clear">
        Clear selection
      </Button>
      <span className="muted small" role="status" data-testid="workbench-cross-hint">
        {cross.hint ?? 'What you type below goes with it as your wish.'}
      </span>
    </div>
  )
}

/** The asks that need no words of the owner; one that cannot be pressed says why. */
function QuickAsks({ session, off, onSay }: { session: StudioSessionDetail; off: boolean; onSay: (ask: SessionAsk) => void }) {
  return (
    <div className="studio-asks" role="group" aria-label="Quick asks" data-testid="workbench-asks">
      {QUICK_ASKS.map(({ ask, label }) => {
        const why = askOffReason(ask, session)
        return (
          <Button key={ask} variant="secondary" onClick={() => onSay(ask)} disabled={off || why !== null} title={why ?? undefined} data-testid={`workbench-ask-${ask}`}>
            {label}
          </Button>
        )
      })}
    </div>
  )
}

/** The field for the owner's own words, and Send. */
function OwnWords({ text, busy, off, onText, onSend }: { text: string; busy: boolean; off: boolean; onText: (text: string) => void; onSend: () => void }) {
  const id = useId()
  const ready = !off && canSend(text)
  return (
    <>
      <div className="studio-say-row">
        <textarea
          className="input studio-say-text"
          value={text}
          maxLength={MAX_SESSION_TEXT}
          rows={3}
          onChange={(e) => onText(e.target.value)}
          onKeyDown={(e) => {
            if (!isSendKey(e)) return
            e.preventDefault()
            if (ready) onSend()
          }}
          disabled={busy}
          placeholder="Write to the AI: what you think, what to change, what to look at"
          aria-label="Write to the AI"
          aria-describedby={`${id}-keys`}
          data-testid="workbench-text"
        />
        <Button variant="secondary" onClick={onSend} disabled={!ready} data-testid="workbench-send">
          {busy ? 'Thinking…' : 'Send'}
        </Button>
      </div>
      <span id={`${id}-keys`} className="hint">
        Cmd+Enter or Ctrl+Enter sends. A quick ask sends what is typed with it.
      </span>
    </>
  )
}

interface WorkbenchTalkProps {
  session: StudioSessionDetail
  text: string
  /** How many angles are ticked for a cross. */
  ticked: number
  /** The AI is answering. */
  busy: boolean
  blocked: Blocked | null
  error: string | null
  progress?: ReactNode
  onText: (text: string) => void
  onSay: (ask: SessionAsk) => void
  onCross: () => void
  onClearSelection: () => void
}

/** The bar over the foot of the pane where the owner talks to the AI: a cross, what stands in the way, the quick asks, the field and Send. */
export function WorkbenchTalk({ session, text, ticked, busy, blocked, error, progress, onText, onSay, onCross, onClearSelection }: WorkbenchTalkProps) {
  const id = useId()
  const off = busy || blocked !== null
  return (
    <div className="studio-say" data-testid="workbench-say">
      <CrossBar ticked={ticked} busy={busy} off={off} onCross={onCross} onClear={onClearSelection} />
      {blocked && (
        <Hint tone="warn" id={`${id}-blocked`} data-testid="workbench-blocked">
          {blocked.text} <a href={blocked.fix.href}>{blocked.fix.label}</a>
        </Hint>
      )}
      {progress}
      <ErrorNote error={error} />
      <QuickAsks session={session} off={off} onSay={onSay} />
      <OwnWords text={text} busy={busy} off={off} onText={onText} onSend={() => onSay('free')} />
    </div>
  )
}
