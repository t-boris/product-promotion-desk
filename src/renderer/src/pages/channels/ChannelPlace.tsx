import { useState } from 'react'
import { CORRECT_ADDRESS, correctAddressNote, type AccountAddressOffer } from '../../../../shared/channel-address'
import type { Account, Channel, PlatformInfo } from '../../../../shared/types'
import { call, useAction, useQuery } from '../../hooks'
import { Button, ErrorNote, Hint } from '../../ui'
import { accountsFor, type AccountChoices } from './add-channel'
import { accountOptionLabel } from './model'

export const MOVE_NOTE = 'The channel keeps its drafts, discussions and history. It goes back to setup: it is checked with the new account and waits for you to activate it, and a draft approved for the old account is approved again before it goes out.'
export const ADDRESS_NOTE = 'The platform cannot tell whether this channel is the place of the account’s key (a newer Facebook Page has two numbers). If it is, use the account’s address below. The channel keeps its history; posts approved for the old address are approved again before they go out, and a post the platform already holds for its time goes out as planned.'

/** One group of the list of accounts; a group with no account is not drawn. */
function AccountGroup({ label, accounts, platforms }: { label: string; accounts: Account[]; platforms: PlatformInfo[] }) {
  if (accounts.length === 0) return null
  return (
    <optgroup label={label}>
      {accounts.map((a) => (
        <option key={a.id} value={a.id}>
          {accountOptionLabel(a, platforms)}
        </option>
      ))}
    </optgroup>
  )
}

interface MoveFormProps {
  choices: AccountChoices
  platforms: PlatformInfo[]
  /** The account picked in the list, or empty. */
  chosen: string
  moving: { busy: boolean; error: string | null }
  onChoose: (accountId: string) => void
  onMove: (accountId: string) => void
  onCancel: () => void
}

/** The list of the accounts that could serve the channel, and "Move channel". */
function MoveForm({ choices: { mine, others }, platforms, chosen, moving, onChoose, onMove, onCancel }: MoveFormProps) {
  // A choice made before is used only while it is still in the list (after a move it is the channel's own account).
  const listed = [...mine, ...others]
  const target = (listed.some((a) => a.id === chosen) ? chosen : listed[0]?.id) ?? ''
  return (
    <div className="stack" data-testid="channel-account-change">
      <select className="input" value={target} onChange={(e) => onChoose(e.target.value)} aria-label="Account" data-testid="channel-account-select">
        <AccountGroup label={others.length > 0 ? 'Used by this product' : 'Accounts'} accounts={mine} platforms={platforms} />
        <AccountGroup label={mine.length > 0 ? 'Other accounts of the library' : 'Accounts'} accounts={others} platforms={platforms} />
      </select>
      <Hint>{MOVE_NOTE}</Hint>
      <ErrorNote error={moving.error} />
      <div className="row">
        <Button variant="primary" onClick={() => onMove(target)} disabled={moving.busy || target === ''} data-testid="channel-move">
          {moving.busy ? 'Moving…' : 'Move channel'}
        </Button>
        <Button onClick={onCancel} disabled={moving.busy} data-testid="channel-move-cancel">
          Cancel
        </Button>
      </div>
    </div>
  )
}

/**
 * The channel's account, and "Change" when another account of the platform could serve it (a channel connected with the wrong login). The
 * choice is a list of the platform's accounts, the product's own first; "Move channel" moves it, nothing is posted.
 */
export function ChannelAccount({ channel, account, accounts, platforms }: { channel: Channel; account: Account | undefined; accounts: Account[]; platforms: PlatformInfo[] }) {
  const [open, setOpen] = useState(false)
  const productChannels = useQuery('channels.list', { productId: channel.productId }, ['channels'])
  const choices = accountsFor(channel.platform, accounts, channel.productId, (productChannels.data ?? []).filter((c) => c.id !== channel.id))
  const mine = choices.mine.filter((a) => a.id !== channel.accountId)
  const others = choices.others.filter((a) => a.id !== channel.accountId)
  const [chosen, setChosen] = useState<string>('')
  const [move, moving] = useAction(async (accountId: string) => {
    await call('channels.setAccount', { channelId: channel.id, accountId })
    setChosen('')
    setOpen(false)
  })
  const label = account ? accountOptionLabel(account, platforms) : 'Unknown account'
  if (mine.length + others.length === 0) return <span data-testid="channel-account">{label}</span>
  if (!open) {
    return (
      <span className="row" data-testid="channel-account">
        <span>{label}</span>
        <Button variant="quiet" onClick={() => setOpen(true)} data-testid="channel-change-account">
          Change
        </Button>
      </span>
    )
  }
  return <MoveForm choices={{ mine, others }} platforms={platforms} chosen={chosen} moving={moving} onChoose={setChosen} onMove={(accountId) => void move(accountId)} onCancel={() => setOpen(false)} />
}

/**
 * The channel's address, and the account's own address where the server offers it (`channels.accountAddress`); a different place that is only
 * watched is never offered. Pressed, the channel takes that address and is checked again; its history stays.
 */
export function ChannelAddress({ channel }: { channel: Channel }) {
  const offer = useQuery('channels.accountAddress', { channelId: channel.id }, ['channels', 'accounts'])
  const [useOwn, using] = useAction(() => call('channels.useAccountAddress', { channelId: channel.id }))
  return (
    <>
      <span data-testid="channel-address">{channel.url}</span>
      {offer.data && <AccountAddressOffered channel={channel} offer={offer.data} busy={using.busy} error={using.error} onUse={() => void useOwn()} />}
    </>
  )
}

/**
 * What is offered beside the address, in the words of its case: "Use the account's address" where the platform cannot tell whether the channel is
 * the place of the account's key, and "Correct the channel's address" where the address names another profile than the account is (a mistyped
 * handle), with one sentence that says both addresses and what the press does.
 */
export function AccountAddressOffered({ channel, offer, busy, error, onUse }: { channel: Pick<Channel, 'url'>; offer: AccountAddressOffer; busy: boolean; error: string | null; onUse: () => void }) {
  const correcting = offer.kind === 'other_profile'
  return (
    <span className="stack" data-testid={correcting ? 'channel-correct-address-offer' : 'channel-account-address'}>
      <Hint>{correcting ? correctAddressNote(channel.url, offer) : ADDRESS_NOTE}</Hint>
      {!correcting && (
        <span className="small muted" data-no-i18n>
          {offer.name} · {offer.url}
        </span>
      )}
      <ErrorNote error={error} />
      <span className="row">
        <Button onClick={onUse} disabled={busy} data-testid={correcting ? 'channel-correct-address' : 'channel-use-account-address'}>
          {busy ? 'Checking…' : correcting ? CORRECT_ADDRESS : "Use the account's address"}
        </Button>
      </span>
    </span>
  )
}
