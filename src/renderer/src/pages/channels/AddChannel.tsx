import type { PlatformInfo } from '../../../../shared/types'
import { Button, ErrorNote, Hint, ObjectHeader, useOpenForm } from '../../ui'
import { platformChoices, platformLine } from './add-channel'
import { AddChannelAccount } from './AddChannelAccount'
import { AddChannelAddress } from './AddChannelAddress'
import type { Blocked } from './suggestion-block'
import { useAddChannel, type AddChannelFlow, type AddChannelStart } from './useAddChannel'

export { ONE_LOGIN_SPEAKS } from './AddChannelAddress'

/**
 * "Add a channel": the one way to connect any platform, in four short steps. Where (the platform, each with a line on what the application does
 * there), which account (only that platform's; chosen for the owner when there is one), the address (typed, found in the account's own browser,
 * or an idea from the AI under the field), and Connect. Nothing is posted and nothing is read until the channel is connected; an idea is only
 * an idea until "Use this" and "Connect channel" are pressed. The accounts themselves live on their own screen: this flow only links there.
 */
export function AddChannel({
  blocked,
  engineLabel,
  onCancel,
  ...start
}: AddChannelStart & {
  blocked: Blocked | null
  engineLabel: string | undefined
  /** Closes the flow; absent when there is nothing to go back to (no channel yet). */
  onCancel?: () => void
}) {
  const { product, accounts, platforms } = start
  const submitVariant = useOpenForm()
  const flow = useAddChannel(start)

  return (
    <form className="pane add-channel" onSubmit={(e) => void flow.submit(e)} data-testid="add-channel">
      <ObjectHeader
        title="Add a channel"
        meta={`Four short steps for ${product.name}; the AI helps in step 3. Nothing is posted and nothing is read until the channel is connected.`}
        testId="add-channel-header"
        actions={
          onCancel && (
            <Button onClick={onCancel} data-testid="add-channel-cancel">
              Cancel
            </Button>
          )
        }
      />
      <PlatformStep platforms={platforms} chosen={flow.platformKey} onPick={flow.pick} />
      <AddChannelAccount flow={flow} productId={product.id} platforms={platforms} anyAccounts={accounts.length > 0} mainVariant={submitVariant} />
      <AddChannelAddress flow={flow} productId={product.id} blocked={blocked} engineLabel={engineLabel} />
      <ConnectStep reason={flow.reason} connecting={flow.connecting} variant={submitVariant} />
    </form>
  )
}

function PlatformStep({ platforms, chosen, onPick }: { platforms: PlatformInfo[]; chosen: string | null; onPick: (platform: string) => void }) {
  return (
    <section className="add-step" aria-labelledby="add-step-where">
      <h3 id="add-step-where">1. Where?</h3>
      <p className="muted small">Pick the platform. Each one says what the application does there.</p>
      <div className="add-platforms" role="radiogroup" aria-label="Platform" data-testid="add-platforms">
        {platformChoices(platforms).map((p) => (
          <button key={p.platform} type="button" role="radio" aria-checked={p.platform === chosen} className={`add-platform${p.platform === chosen ? ' on' : ''}`} onClick={() => onPick(p.platform)} data-testid={`add-platform-${p.platform}`}>
            <strong>{p.label}</strong>
            <span className="muted small">{platformLine(p)}</span>
          </button>
        ))}
      </div>
    </section>
  )
}

function ConnectStep({ reason, connecting, variant }: Pick<AddChannelFlow, 'reason' | 'connecting'> & { variant: 'primary' | 'ghost' }) {
  return (
    <section className="add-step" aria-labelledby="add-step-connect">
      <h3 id="add-step-connect">4. Connect</h3>
      <ErrorNote error={connecting.error} />
      <div className="row">
        <Button variant={variant} type="submit" disabled={reason !== null || connecting.busy} data-testid="connect-submit">
          {connecting.busy ? 'Connecting…' : 'Connect channel'}
        </Button>
        {reason !== null ? <Hint data-testid="connect-reason">{reason}</Hint> : <Hint>It appears in the list on the left and opens at once.</Hint>}
      </div>
    </section>
  )
}
