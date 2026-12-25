import { AiProgressPanel } from '../../AiProgress'
import { Button, ErrorNote, Hint } from '../../ui'
import { sendNote } from './reply-composer'
import type { ReplyWindow } from './useReplyWindow'

/** The line under the buttons: why nothing can be sent, how the copying went, or what Send now will do. */
function noteWords({ stopped, copied, accountLabel }: ReplyWindow, where: string): string {
  if (stopped !== '') return stopped
  if (copied === 'yes') return 'Copied. Paste it under the post yourself.'
  if (copied === 'no') return 'Could not copy: select the text and copy it yourself.'
  return sendNote(accountLabel, where)
}

/** The application does not know whether the comment was posted: the owner looks and says. */
function ResolveUnknown({ presses }: Pick<ReplyWindow, 'presses'>) {
  return (
    <div className="reply-resolve" data-testid="reply-resolve">
      <span className="muted small">Look at the post yourself, then tell the app:</span>
      <Button onClick={() => presses.settle('published')} disabled={presses.settling} data-testid="reply-resolve-published">
        It is there
      </Button>
      <Button variant="secondary" onClick={() => presses.settle('not_published')} disabled={presses.settling} data-testid="reply-resolve-not-published">
        It is not there
      </Button>
    </div>
  )
}

/** Under the buttons of the reply window: what a press will do, what it costs, the AI at work, and how the press ended. `where` is who is answered, in words. */
export function ReplyOutcome({ reply, where }: { reply: ReplyWindow; where: string }) {
  const { price, presses, line } = reply
  return (
    <>
      <span className="muted small" data-testid="reply-send-note">
        {noteWords(reply, where)}
      </span>
      {price && (
        <span className="muted small" data-testid="reply-price">
          {price}
        </span>
      )}
      {presses.sending && <AiProgressPanel />}
      {line && (
        <Hint tone={line.tone === 'good' ? undefined : 'warn'} data-testid="reply-send-result" data-state={presses.result?.state}>
          {line.text}
        </Hint>
      )}
      <ErrorNote error={presses.error} />
      {reply.unknown && <ResolveUnknown presses={presses} />}
    </>
  )
}
