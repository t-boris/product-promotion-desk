import { Button, ErrorNote } from '../../ui'
import type { Round } from './reply-composer'
import type { ReplyWindow } from './useReplyWindow'

/** What to change in the text: a wish the owner types, or simply another try. */
function WishRow({ reply }: { reply: ReplyWindow }) {
  const { wish, setWish, ask, asking } = reply
  const canAsk = !asking.busy && wish.trim() !== ''
  return (
    <div className="reply-wish">
      <input
        className="input"
        value={wish}
        maxLength={300}
        placeholder="What to change? For example: shorter, friendlier, no link"
        aria-label="What to change"
        onChange={(e) => setWish(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && canAsk) ask(wish)
        }}
        data-testid="reply-wish"
      />
      <Button variant="secondary" onClick={() => ask(wish)} disabled={!canAsk} data-testid="reply-ask">
        {asking.busy ? 'Writing…' : 'Ask the AI'}
      </Button>
      <Button variant="secondary" onClick={() => ask('')} disabled={asking.busy} data-testid="reply-again">
        Write it again
      </Button>
    </div>
  )
}

/** The rounds that led to the text, folded; nothing while there is only the first one. */
function RoundsSoFar({ rounds }: { rounds: readonly Round[] }) {
  if (rounds.length <= 1) return null
  return (
    <details className="reply-rounds" data-testid="reply-rounds">
      <summary className="muted small">The rounds so far ({rounds.length})</summary>
      <ol>
        {rounds.map((round, index) => (
          <li key={index}>
            {round.wish && <span className="muted small">You: {round.wish}</span>}
            <span className="reply-round-text">{round.text}</span>
          </li>
        ))}
      </ol>
    </details>
  )
}

/** The text of the comment, which the owner changes by hand or has the AI change. */
export function ReplyWriter({ reply }: { reply: ReplyWindow }) {
  const { text, type, asking, rounds } = reply
  return (
    <>
      <textarea
        className="input"
        rows={6}
        value={text}
        placeholder={asking.busy ? 'The AI is writing…' : 'The comment to leave'}
        onChange={(e) => type(e.target.value)}
        aria-label="The comment to leave"
        data-testid="reply-text"
      />
      <WishRow reply={reply} />
      <ErrorNote error={asking.error} />
      <RoundsSoFar rounds={rounds} />
    </>
  )
}
