import { useState } from 'react'
import { ASSISTANT_LIMITS, type AssistantMemory } from '../../../shared/assistant'
import { call, useAction } from '../hooks'
import { Button, ConfirmAction, ErrorNote, Hint, formatTime } from '../ui'

/** What the assistant remembers of the owner's words about the product: each entry can be read at its source, changed and forgotten. */
export function MemoryList({ productId, memory, onSource }: { productId: string; memory: AssistantMemory[]; onSource: (messageId: string) => void }) {
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null)
  const [forgotten, setForgotten] = useState(false)
  const [save, saving] = useAction(async (entry: { id: string; text: string }) => {
    await call('assistant.memory.save', { productId, ...entry })
    setEditing(null)
  })
  const [forget, forgetting] = useAction(async (id: string) => {
    await call('assistant.memory.forget', { productId, id })
    setForgotten(true)
  })
  const busy = saving.busy || forgetting.busy
  return (
    <div className="assist-memory" data-testid="assistant-memory">
      {forgotten && <p className="assist-note" role="status">Forgotten. The messages it came from stay in the conversation, are marked there, and the AI no longer gets them.</p>}
      <ErrorNote error={saving.error ?? forgetting.error} />
      {memory.length === 0 && <p className="muted">Nothing yet. What you tell the assistant about the product appears here.</p>}
      {memory.map((entry) => (
        <div className="assist-entry" key={entry.id} data-testid="assistant-memory-entry">
          {editing?.id === entry.id ? (
            <form className="stack" onSubmit={(event) => { event.preventDefault(); if (!busy) void save(editing) }}>
              <textarea className="input" rows={3} autoFocus value={editing.text} maxLength={ASSISTANT_LIMITS.memory} disabled={busy} aria-label="What to remember"
                onChange={(event) => setEditing({ ...editing, text: event.target.value })} data-testid="assistant-memory-text" />
              <div className="row">
                <Button type="submit" variant="primary" disabled={busy || !editing.text.trim()} data-testid="assistant-memory-save">Save</Button>
                <Button disabled={busy} onClick={() => setEditing(null)}>Cancel</Button>
              </div>
            </form>
          ) : (
            <>
              <p translate="no">{entry.text}</p>
              <div className="muted small">
                <span>Your words</span>, {formatTime(entry.createdAt)}
                {entry.changedAt && <> · <span>changed by you</span></>}
                {entry.sources[0] && <> · <button type="button" className="link-btn" onClick={() => onSource(entry.sources[0]!)} data-testid="assistant-memory-source">show the message</button></>}
              </div>
              <div className="row">
                <Button variant="quiet" disabled={busy} onClick={() => setEditing({ id: entry.id, text: entry.text })} data-testid="assistant-memory-edit">Change</Button>
                <ConfirmAction label="Forget" question="Forget this? The messages it stands in will no longer reach the AI, as a whole." confirmLabel="Forget" variant="quiet" disabled={busy}
                  onConfirm={() => forget(entry.id)} testId="assistant-memory-forget" confirmTestId="assistant-memory-forget-confirm" />
              </div>
            </>
          )}
        </div>
      ))}
      <Hint>These are your words, not customer answers and not stories of a study. “Forget” deletes the entry; the text of the messages stays in the saved conversation.</Hint>
    </div>
  )
}
