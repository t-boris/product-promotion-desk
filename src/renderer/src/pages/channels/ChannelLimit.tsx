import { useState } from 'react'
import { MAX_CHANNEL_LIMIT, limitLine } from '../../../../shared/product-choices'
import { call, useAction, useQuery } from '../../hooks'
import { Button, ErrorNote } from '../../ui'

/** The field of the limit while the owner edits it: it starts from the saved number, and "No limit" is offered where there is one. */
function ChannelLimitForm({ limit, busy, onSave, onCancel }: { limit: number | null; busy: boolean; onSave: (limit: number | null) => void; onCancel: () => void }) {
  const [text, setText] = useState(limit === null ? '' : String(limit))
  const n = Number(text)
  const ready = Number.isInteger(n) && n >= 1 && n <= MAX_CHANNEL_LIMIT
  return (
    <>
      <input className="input channel-limit-input" type="number" min={1} max={MAX_CHANNEL_LIMIT} step={1} value={text} onChange={(e) => setText(e.target.value)} disabled={busy} aria-label="Limit on channels in work" data-testid="channel-limit-value" />
      <Button variant="primary" onClick={() => onSave(n)} disabled={busy || !ready} data-testid="channel-limit-save">
        Save
      </Button>
      {limit !== null && (
        <Button onClick={() => onSave(null)} disabled={busy} data-testid="channel-limit-none">
          No limit
        </Button>
      )}
      <Button variant="quiet" onClick={onCancel} disabled={busy}>
        Cancel
      </Button>
    </>
  )
}

/**
 * The owner's limit on channels in work (DEC-071): a number of their own, shown beside how many channels are active. It blocks nothing and
 * pauses nothing; the owner parks a channel themselves.
 */
export function ChannelLimit({ productId }: { productId: string }) {
  const choices = useQuery('choices.get', { productId }, ['products', 'channels'])
  const [editing, setEditing] = useState(false)
  const [save, saving] = useAction(async (limit: number | null) => {
    await call('choices.set', { productId, channelLimit: limit })
    setEditing(false)
  })
  const view = choices.data
  if (!view) return null
  return (
    <div className="row" data-testid="channel-limit">
      <span className={view.channelLimit !== null && view.inWork > view.channelLimit ? 'health-fell' : undefined} data-testid="channel-limit-line">
        Channels of this product: {limitLine(view.inWork, view.channelLimit)}
      </span>
      {editing ? (
        <ChannelLimitForm limit={view.channelLimit} busy={saving.busy} onSave={(limit) => void save(limit)} onCancel={() => setEditing(false)} />
      ) : (
        <Button variant="quiet" onClick={() => setEditing(true)} data-testid="channel-limit-edit">
          {view.channelLimit === null ? 'Set my limit' : 'Change my limit'}
        </Button>
      )}
      <ErrorNote error={saving.error} />
    </div>
  )
}
