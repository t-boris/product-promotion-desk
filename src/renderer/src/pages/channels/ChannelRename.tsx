import { useEffect, useRef, useState, type FormEvent } from 'react'
import { CHANNEL_NAME_LIMIT, channelDisplayName, channelRenameProblem, normalizeChannelName } from '../../../../shared/channel-name'
import type { Channel } from '../../../../shared/types'
import { call, useAction } from '../../hooks'
import { Button, useOpenForm } from '../../ui'

/** The owner's own name for a channel, while it is edited: "Rename" of the header opens it, the form below the header saves it. */
export function useChannelRename(channel: Channel) {
  const [renaming, setRenaming] = useState(false)
  const saveVariant = useOpenForm(renaming)
  const [draft, setDraft] = useState(channelDisplayName(channel))
  const input = useRef<HTMLInputElement>(null)
  const [saveName, savingName] = useAction(async (nextName: string | null) => {
    await call('channels.rename', { channelId: channel.id, name: nextName })
    setRenaming(false)
  })
  const problem = channelRenameProblem(channel.name, channel.target, draft)

  useEffect(() => {
    setRenaming(false)
    setDraft(channelDisplayName(channel))
  }, [channel.id])

  useEffect(() => {
    if (renaming) input.current?.select()
  }, [renaming])

  function open(): void {
    setDraft(channelDisplayName(channel))
    setRenaming(true)
  }
  function submit(event: FormEvent): void {
    event.preventDefault()
    if (problem !== null) return
    const cleaned = normalizeChannelName(draft)
    void saveName(cleaned === '' || cleaned === channel.target ? null : cleaned)
  }
  return {
    renaming,
    open,
    close: () => setRenaming(false),
    draft,
    setDraft,
    input,
    problem,
    submit,
    /** Forgets the name: the channel is called by its address again. */
    useAddress: () => void saveName(null),
    saveVariant,
    saving: savingName.busy,
    error: savingName.error
  }
}

export function ChannelRenameForm({ channel, rename }: { channel: Channel; rename: ReturnType<typeof useChannelRename> }) {
  return (
    <form className="pick-row" onSubmit={rename.submit} data-testid={`channel-rename-form-${channel.id}`}>
      <input
        ref={rename.input}
        className="input"
        value={rename.draft}
        maxLength={CHANNEL_NAME_LIMIT}
        placeholder={channel.target}
        onChange={(e) => rename.setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') rename.close()
        }}
        aria-label="Name of this channel"
        autoComplete="off"
        data-testid={`channel-rename-input-${channel.id}`}
      />
      <Button variant={rename.saveVariant} type="submit" disabled={rename.problem !== null || rename.saving} data-testid={`channel-rename-save-${channel.id}`}>
        {rename.saving ? 'Saving…' : 'Save name'}
      </Button>
      {channel.name && (
        <Button variant="quiet" onClick={() => rename.useAddress()} disabled={rename.saving} data-testid={`channel-rename-reset-${channel.id}`}>
          Use address
        </Button>
      )}
      <Button onClick={rename.close} disabled={rename.saving} data-testid={`channel-rename-cancel-${channel.id}`}>
        Cancel
      </Button>
    </form>
  )
}
