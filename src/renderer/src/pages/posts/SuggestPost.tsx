import { Fragment, type ReactNode } from 'react'
import { channelDisplayName } from '../../../../shared/channel-name'
import type { Channel, Id } from '../../../../shared/types'
import { call, useAction } from '../../hooks'
import { Button, MenuItem, RowMenu } from '../../ui'
import { canPost } from './post-channels'

export interface Suggesting {
  suggest: (channelId: Id) => Promise<unknown>
  /** A post of a person that promotes nothing. */
  suggestPersonal: (channelId: Id) => Promise<unknown>
  busy: boolean
  error: string | null
}

/** Asks the AI for a post of the product, or for a personal one, on a channel. */
export function useSuggestPost(): Suggesting {
  const [suggest, suggesting] = useAction(async (channelId: Id) => {
    await call('publications.suggest', { channelId })
  })
  const [suggestPersonal, suggestingPersonal] = useAction(async (channelId: Id) => {
    await call('publications.suggestPersonal', { channelId })
  })
  return { suggest, suggestPersonal, busy: suggesting.busy || suggestingPersonal.busy, error: suggesting.error ?? suggestingPersonal.error }
}

type MenuContent = (close: () => void) => ReactNode

/** One entry of the menu: it closes the menu and asks the AI. */
function Choice({ close, ask, disabled, children }: { close: () => void; ask: () => Promise<unknown>; disabled: boolean; children: ReactNode }) {
  return (
    <MenuItem
      onClick={() => {
        close()
        void ask()
      }}
      disabled={disabled}
    >
      {children}
    </MenuItem>
  )
}

/** "Suggest with AI": a menu where there is something to choose (the channel, or the kind of post on a person's channel), else a button. */
export function SuggestPost({ channels, anyChannel, target, isPersonal, suggesting }: { channels: Channel[]; /** The filter is on no channel. */ anyChannel: boolean; /** The channel the post would go to when none is chosen here. */ target: Channel | undefined; isPersonal: (channel: Channel) => boolean; suggesting: Suggesting }) {
  const { suggest, suggestPersonal, busy } = suggesting
  const label = busy ? 'Asking the AI…' : 'Suggest with AI'

  const channelChoices: MenuContent = (close) =>
    channels.filter(canPost).map((channel) => (
      <Fragment key={channel.id}>
        <Choice close={close} ask={() => suggest(channel.id)} disabled={busy}>
          {channelDisplayName(channel)}
        </Choice>
        {isPersonal(channel) && (
          <Choice close={close} ask={() => suggestPersonal(channel.id)} disabled={busy}>
            {channelDisplayName(channel)} · Personal post (no promo)
          </Choice>
        )}
      </Fragment>
    ))
  const kindChoices = (channelId: Id): MenuContent => (close) => (
    <>
      <Choice close={close} ask={() => suggest(channelId)} disabled={busy}>
        Product post
      </Choice>
      <Choice close={close} ask={() => suggestPersonal(channelId)} disabled={busy}>
        Personal post (non-promotional)
      </Choice>
    </>
  )
  const choicesNow = (): MenuContent | null => {
    if (channels.length > 1 && anyChannel) return channelChoices
    return target && isPersonal(target) ? kindChoices(target.id) : null
  }

  const choices = choicesNow()
  if (choices) {
    return (
      <RowMenu label={label} testId="suggest-publication">
        {choices}
      </RowMenu>
    )
  }
  return (
    // An AI helper is never the filled button: the owner's own way ("Write one myself") is as near as the AI's.
    <Button icon="sparkles" onClick={() => target && void suggest(target.id)} disabled={!target || busy} data-testid="suggest-publication">
      {label}
    </Button>
  )
}
