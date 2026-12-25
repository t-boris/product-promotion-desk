import { useId, type ReactNode } from 'react'
import { MAX_IDEA_DETAIL, MAX_IDEA_TITLE, MAX_IDEA_WISH } from '../../../../shared/studio'
import type { Blocked } from '../../assist/block'
import { Button, ErrorNote, Hint } from '../../ui'
import { COUNT_CHOICES } from './studio-view'

interface IdeaAskProps {
  wish: string
  count: number
  /** The AI is working on ideas or on a mix. */
  busy: boolean
  blocked: Blocked | null
  error: string | null
  /** What to say after the AI answered (ideas left out because they are kept already). */
  note: string | null
  /** What the AI is doing now, while it works. */
  progress?: ReactNode
  /** The form for the owner's own idea is open: the button that opens it steps back. */
  adding: boolean
  onWish: (text: string) => void
  onCount: (count: number) => void
  onAsk: () => void
  onAddOwn: () => void
}

/** What the ideas should be about. Enter asks the AI, unless it is at work or cannot be asked. */
function WishField({ wish, busy, blocked, onWish, onAsk }: Pick<IdeaAskProps, 'wish' | 'busy' | 'blocked' | 'onWish' | 'onAsk'>) {
  return (
    <label className="field studio-ask-wish">
      <span className="field-label">What should the ideas be about?</span>
      <input
        className="input"
        value={wish}
        maxLength={MAX_IDEA_WISH}
        onChange={(e) => onWish(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !busy && !blocked) onAsk()
        }}
        disabled={busy}
        placeholder="Leave empty and the AI looks at what it knows."
        data-testid="studio-wish"
      />
    </label>
  )
}

function CountField({ count, busy, onCount }: Pick<IdeaAskProps, 'count' | 'busy' | 'onCount'>) {
  return (
    <label className="field studio-ask-count">
      <span className="field-label">How many</span>
      <select className="input" value={count} onChange={(e) => onCount(Number(e.target.value))} disabled={busy} data-testid="studio-count">
        {COUNT_CHOICES.map((n) => (
          <option key={n} value={n}>
            {n}
          </option>
        ))}
      </select>
    </label>
  )
}

/**
 * The top row of the board: what the ideas should be about (or nothing: the AI then looks at what it knows), how many, and the two ways to get
 * an idea: ask the AI, or add one's own. The AI control is never the filled button.
 */
export function IdeaAsk({ wish, count, busy, blocked, error, note, progress, adding, onWish, onCount, onAsk, onAddOwn }: IdeaAskProps) {
  const id = useId()
  return (
    <div className="studio-ask" data-testid="studio-ask">
      <div className="studio-ask-row">
        <WishField wish={wish} busy={busy} blocked={blocked} onWish={onWish} onAsk={onAsk} />
        <CountField count={count} busy={busy} onCount={onCount} />
        <Button variant="secondary" icon="sparkles" onClick={onAsk} disabled={busy || blocked !== null} aria-describedby={blocked ? `${id}-blocked` : undefined} data-testid="studio-ask-ai">
          {busy ? 'Thinking…' : 'Ask the AI for ideas'}
        </Button>
        <Button icon="plus" onClick={onAddOwn} disabled={adding} data-testid="studio-add-own">
          Add my own idea
        </Button>
      </div>
      {blocked && (
        <Hint tone="warn" id={`${id}-blocked`} data-testid="studio-blocked">
          {blocked.text} <a href={blocked.fix.href}>{blocked.fix.label}</a>
        </Hint>
      )}
      {progress}
      <ErrorNote error={error} />
      {note && (
        <p className="hint" role="status" data-testid="studio-ask-note">
          {note}
        </p>
      )}
    </div>
  )
}

/** The owner's own idea: a title and, if they wish, what the post would say. Kept as it is written; nothing asks the AI. */
export function OwnIdeaForm({
  title,
  detail,
  busy,
  error,
  saveVariant,
  onTitle,
  onDetail,
  onSave,
  onCancel
}: {
  title: string
  detail: string
  busy: boolean
  error: string | null
  saveVariant: 'primary' | 'ghost'
  onTitle: (text: string) => void
  onDetail: (text: string) => void
  onSave: () => void
  onCancel: () => void
}) {
  return (
    <form
      className="card studio-own"
      onSubmit={(event) => {
        event.preventDefault()
        if (title.trim() !== '' && !busy) onSave()
      }}
      data-testid="studio-own-form"
    >
      <label className="field">
        <span className="field-label">Your idea</span>
        <input className="input" value={title} maxLength={MAX_IDEA_TITLE} onChange={(e) => onTitle(e.target.value)} disabled={busy} autoFocus placeholder="A short name: for example, a proposal on a yacht" data-testid="studio-own-title" />
      </label>
      <label className="field">
        <span className="field-label">What the post would say (optional)</span>
        <textarea className="input" value={detail} maxLength={MAX_IDEA_DETAIL} rows={3} onChange={(e) => onDetail(e.target.value)} disabled={busy} data-testid="studio-own-detail" />
      </label>
      <ErrorNote error={error} />
      <div className="form-actions">
        <Button onClick={onCancel} disabled={busy}>
          Cancel
        </Button>
        <Button type="submit" variant={saveVariant} disabled={busy || title.trim() === ''} data-testid="studio-own-save">
          Keep the idea
        </Button>
      </div>
    </form>
  )
}
