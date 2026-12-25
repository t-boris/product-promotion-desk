import { useState, type KeyboardEvent } from 'react'
import { channelDisplayName } from '../../../../shared/channel-name'
import { platformLabel } from '../../../../shared/post-format'
import type { Account, Channel, PlatformInfo, Product } from '../../../../shared/types'
import { call, useAction } from '../../hooks'
import { CHANNEL_TABS, channelHref, type ChannelTab } from '../../route'
import { tabAfterKey } from '../../tab-keys'
import { Button, ErrorNote, Hint, ObjectHeader } from '../../ui'
import { isWatchable } from '../feed/watching-line'
import { CapabilityCard } from './CapabilityCard'
import { ChannelMixCard } from './ChannelMixCard'
import { ChannelPlanCard } from './ChannelPlanCard'
import { ChannelRenameForm, useChannelRename } from './ChannelRename'
import { LookAroundCard } from './LookAroundCard'
import { ChannelStatusCard } from './ChannelStatusCard'
import { ModeSelector } from './ModeSelector'
import { OpenAccountBrowser } from './OpenAccountBrowser'
import { PostingTimesCard } from './PostingTimesCard'
import { PostResultsCard } from './PostResultsCard'
import { TrialCard } from './TrialCard'
import { SettingsForm } from './SettingsForm'
import type { SetupStage } from './setup-stage'

export const CHANNEL_TAB_LABEL: Record<ChannelTab, string> = { status: 'Status', results: 'Results', plan: 'Plan', mix: 'Content mix', settings: 'Settings' }

interface ChannelPageProps {
  channel: Channel
  tab: ChannelTab
  products: Product[]
  accounts: Account[]
  platforms: PlatformInfo[]
  planBlockedReason: string | null
  /** The setup stage whose button is the screen's filled one: "Assess channel" and "Activate" are filled only at their own stage, and not at all (null) while the path's next stage is elsewhere. */
  stage: SetupStage | null
  /** The page stands beside the list of channels (the Channels screen): there is nothing to go back to. */
  listed?: boolean
  onRemoved: () => void
}

/** The line under the channel's name: the platform, who serves the channel, and its address where the name is the owner's own. */
function channelMeta(channel: Channel, account: Account | undefined): string {
  const served = `${platformLabel(channel.platform)} · ${account?.label ?? 'Unknown account'}`
  return channel.name ? `${served} · ${channel.target}` : served
}

/** "Rename", "Open browser" and "Check now", each where it makes sense. */
function HeaderActions({ channel, account, rename, checking, onCheck }: { channel: Channel; account: Account | undefined; rename: ReturnType<typeof useChannelRename>; checking: boolean; onCheck: () => void }) {
  return (
    <>
      {!rename.renaming && (
        <Button onClick={rename.open} data-testid={`channel-rename-${channel.id}`}>
          Rename
        </Button>
      )}
      {/* The channel's own page in the browser of its account, to look around signed in as it (DEC-028). */}
      {account && <OpenAccountBrowser key={account.id} account={account} open={() => call('accounts.openBrowser', { accountId: account.id, url: channel.url })} testId="channel-browse" />}
      {/* A check is for a channel the app looks at: through a connector or, where it has none, in the browser (DEC-042). */}
      {isWatchable(channel) && (
        <Button onClick={onCheck} disabled={checking} data-testid="check-now">
          {checking ? 'Checking…' : 'Check now'}
        </Button>
      )}
    </>
  )
}

function ChannelTabs({ channelId, shown }: { channelId: string; shown: ChannelTab }) {
  function moveByKey(event: KeyboardEvent, from: ChannelTab): void {
    const next = tabAfterKey(CHANNEL_TABS, from, event.key)
    if (next === null) return
    event.preventDefault()
    window.location.hash = channelHref(channelId, next)
    // The page keeps the row, so the focus follows the tab that was chosen.
    document.getElementById(`channel-tab-${next}-${channelId}`)?.focus()
  }
  return (
    <div className="tabs" role="tablist" aria-label="Channel sections">
      {CHANNEL_TABS.map((id) => (
        <button
          key={id}
          role="tab"
          id={`channel-tab-${id}-${channelId}`}
          aria-selected={shown === id}
          aria-controls={`channel-panel-${channelId}`}
          tabIndex={shown === id ? 0 : -1}
          className={`tab ${shown === id ? 'active' : ''}`}
          onClick={() => (window.location.hash = channelHref(channelId, id))}
          onKeyDown={(event) => moveByKey(event, id)}
          data-testid={`channel-tab-${id}`}
        >
          {CHANNEL_TAB_LABEL[id]}
        </button>
      ))}
    </div>
  )
}

/** The cards of the open tab. */
function ChannelTabCards({ channel, tab, products, accounts, platforms, planBlockedReason, stage, onRemoved }: Omit<ChannelPageProps, 'listed'>) {
  const account = accounts.find((a) => a.id === channel.accountId)
  const platform = platforms.find((p) => p.platform === channel.platform)
  return (
    <>
      {tab === 'status' && (
        <>
          <ChannelStatusCard channel={channel} product={products.find((p) => p.id === channel.productId)} account={account} accounts={accounts} platforms={platforms} platform={platform} filled={stage === 'activate'} onRemoved={onRemoved} />
          {/* Right under the status, above the long table of abilities: it is what the owner reaches for when they come to read the place. */}
          <LookAroundCard channel={channel} />
          <CapabilityCard channel={channel} filled={stage === 'assess'} platform={platform} />
        </>
      )}
      {tab === 'results' && (
        <>
          <TrialCard channel={channel} />
          <PostResultsCard channel={channel} />
        </>
      )}
      {tab === 'plan' && <ChannelPlanCard channel={channel} platforms={platforms} blockedReason={planBlockedReason} />}
      {/* The content mix reads the plan's steps for its proposal; its "Let the AI propose a mix" is off for the same reason the plan's button is, but only when it would need the AI. */}
      {tab === 'mix' && <ChannelMixCard channel={channel} blockedReason={planBlockedReason} />}
      {tab === 'settings' && (
        <>
          <ModeSelector channel={channel} />
          {/* Remounted when the saved settings change elsewhere, so the form never shows stale values. */}
          <SettingsForm key={JSON.stringify(channel.settings)} channel={channel} />
          <PostingTimesCard key={`times:${JSON.stringify(channel.settings.postingSlots)}`} channel={channel} />
        </>
      )}
    </>
  )
}

/**
 * One channel (DEC-037): its header (the address, who serves it, "Open browser" and "Check now") and four tabs that regroup what the
 * channel's single column of six cards held. Status: where it stands and what its account can do there. Plan: what the AI intends for
 * it. Content mix: how often it prepares the owner's own posts. Settings: how the app behaves there.
 */
export function ChannelPage({ listed = false, ...props }: ChannelPageProps) {
  const { channel, tab } = props
  const account = props.accounts.find((a) => a.id === channel.accountId)
  const [lastCheck, setLastCheck] = useState<string | null>(null)
  const rename = useChannelRename(channel)
  const [checkNow, checking] = useAction(async () => {
    const run = await call('channels.checkNow', { channelId: channel.id })
    setLastCheck(`${run.status}: ${run.summary}`)
  })

  return (
    <div className="pane" data-testid={`channel-detail-${channel.id}`}>
      {!listed && (
        <a className="back-link" href="#/channels" data-testid="channels-back">
          All channels
        </a>
      )}
      <ObjectHeader
        title={channelDisplayName(channel)}
        meta={channelMeta(channel, account)}
        testId="channel-header"
        actions={<HeaderActions channel={channel} account={account} rename={rename} checking={checking.busy} onCheck={() => void checkNow()} />}
      />
      {rename.renaming && <ChannelRenameForm channel={channel} rename={rename} />}
      <ErrorNote error={rename.error ?? checking.error} />
      {lastCheck && <Hint data-testid="check-result">Last check: {lastCheck}</Hint>}
      <ChannelTabs channelId={channel.id} shown={tab} />
      <div className="stack" role="tabpanel" id={`channel-panel-${channel.id}`} aria-labelledby={`channel-tab-${tab}-${channel.id}`} data-testid={`channel-panel-${tab}`}>
        <ChannelTabCards {...props} />
      </div>
    </div>
  )
}
