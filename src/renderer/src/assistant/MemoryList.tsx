import { useState, type ComponentProps } from 'react'
import { ASSISTANT_LIMITS, type AssistantMemory, type AssistantTerm, type TermState } from '../../../shared/assistant'
import { call, useAction } from '../hooks'
import { Button, ConfirmAction, ErrorNote, Hint, formatTime } from '../ui'

/** The words of an entry being changed. */
interface Draft {
  id: string
  text: string
}

function MemoryForm({ draft, busy, onChange, onSave }: { draft: Draft; busy: boolean; onChange: (draft: Draft | null) => void; onSave: () => void }) {
  return (
    <form className="stack" onSubmit={(event) => { event.preventDefault(); if (!busy) onSave() }}>
      <textarea className="input" rows={3} autoFocus value={draft.text} maxLength={ASSISTANT_LIMITS.memory} disabled={busy} aria-label="What to remember"
        onChange={(event) => onChange({ ...draft, text: event.target.value })} data-testid="assistant-memory-text" />
      <div className="row">
        <Button type="submit" variant="primary" disabled={busy || !draft.text.trim()} data-testid="assistant-memory-save">Save</Button>
        <Button disabled={busy} onClick={() => onChange(null)}>Cancel</Button>
      </div>
    </form>
  )
}

function MemoryEntry({ entry, busy, onSource, onEdit, onForget }: {
  entry: AssistantMemory; busy: boolean; onSource: (messageId: string) => void; onEdit: (draft: Draft) => void; onForget: () => ReturnType<ComponentProps<typeof ConfirmAction>['onConfirm']>
}) {
  return (
    <>
      <p translate="no">{entry.text}</p>
      <div className="muted small">
        <span>Your words</span>, {formatTime(entry.createdAt)}
        {entry.changedAt && <> · <span>changed by you</span></>}
        {entry.sources[0] && <> · <button type="button" className="link-btn" onClick={() => onSource(entry.sources[0]!)} data-testid="assistant-memory-source">show the message</button></>}
      </div>
      <div className="row">
        <Button variant="quiet" disabled={busy} onClick={() => onEdit({ id: entry.id, text: entry.text })} data-testid="assistant-memory-edit">Change</Button>
        <ConfirmAction label="Forget" question="Forget this? The messages it stands in will no longer reach the AI, as a whole." confirmLabel="Forget" variant="quiet" disabled={busy}
          onConfirm={onForget} testId="assistant-memory-forget" confirmTestId="assistant-memory-forget-confirm" />
      </div>
    </>
  )
}

/** What the assistant remembers of the owner's words about the product: each entry can be read at its source, changed and forgotten. */
export function MemoryList({ productId, memory, onSource }: { productId: string; memory: AssistantMemory[]; onSource: (messageId: string) => void }) {
  const [editing, setEditing] = useState<Draft | null>(null)
  const [forgotten, setForgotten] = useState(false)
  const [save, saving] = useAction(async (entry: Draft) => {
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
          {editing?.id === entry.id
            ? <MemoryForm draft={editing} busy={busy} onChange={setEditing} onSave={() => void save(editing)} />
            : <MemoryEntry entry={entry} busy={busy} onSource={onSource} onEdit={setEditing} onForget={() => forget(entry.id)} />}
        </div>
      ))}
      <Hint>These are your words, not customer answers and not stories of a study. “Forget” deletes the entry; the text of the messages stays in the saved conversation.</Hint>
    </div>
  )
}

const STATES: { value: TermState; label: string }[] = [
  { value: 'explained', label: 'Explained' },
  { value: 'remembered', label: 'I remember' },
  { value: 'repeat', label: 'Worth repeating' }
]

/** What the owner knows of marketing: one list for all products, which decides what is explained in full and what in a word. */
export function KnowledgeList({ productId, terms }: { productId: string; terms: AssistantTerm[] }) {
  const [setTerm, setting] = useAction((key: string, state: TermState | null) => call('assistant.term', { productId, key, state }))
  return (
    <div className="assist-memory" data-testid="assistant-knowledge">
      <ErrorNote error={setting.error} />
      {terms.length === 0 ? (
        <>
          <p><strong>Nothing here yet.</strong></p>
          <p>I start with the simplest and explain every term on the example of your product. What I explain appears in this list, and you can correct it.</p>
        </>
      ) : <Hint>By this list I decide what to explain in full and what in a word. It is yours and the same for all products. If I am wrong, correct it.</Hint>}
      {terms.map((item) => (
        <div className="assist-entry" key={item.key} data-testid="assistant-term">
          <div className="assist-know-head">
            <strong translate="no">{item.term}</strong>
            <select className="input" value={item.state} disabled={setting.busy} aria-label="What you know" onChange={(event) => void setTerm(item.key, event.target.value as TermState)} data-testid="assistant-term-state">
              {STATES.map((state) => <option key={state.value} value={state.value}>{state.label}</option>)}
            </select>
          </div>
          <p translate="no">{item.definition}</p>
          <div className="muted small">
            <span>Explained on</span> {formatTime(item.explainedAt)}
            {item.checkedAt && <> · <span>{item.state === 'repeat' ? 'not remembered at the check on' : 'remembered at the check on'}</span> {formatTime(item.checkedAt)}</>}
          </div>
          <div><Button variant="quiet" disabled={setting.busy} title="The next time the term comes up you get a full lesson again." onClick={() => void setTerm(item.key, null)} data-testid="assistant-term-remove">Remove from the list</Button></div>
        </div>
      ))}
      {terms.length > 0 && <Hint>“I remember”: I speak briefly. “Worth repeating”: I explain it in full again when it is needed.</Hint>}
    </div>
  )
}
