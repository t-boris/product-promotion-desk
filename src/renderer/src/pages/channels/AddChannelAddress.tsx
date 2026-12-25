import { CHANNEL_NAME_LIMIT, channelDisplayName } from '../../../../shared/channel-name'
import { Field, Hint } from '../../ui'
import { addressLabel, needsSiteProfile } from './add-channel'
import { FindPlace, Ideas } from './FindPlace'
import { addressExample } from './model'
import { PrepareSiteProfile } from './PrepareSiteProfile'
import type { Blocked } from './suggestion-block'
import type { AddChannelFlow } from './useAddChannel'

export const ONE_LOGIN_SPEAKS = 'Only one login of this product speaks in a discussion. The other logins stay quiet in it.'
const ACCOUNT_ADDRESS_HINT = 'The address of the place this account’s key belongs to. You can type another one.'

/** Step 3 of adding a channel: its address, typed, found in the account's own browser, or taken from an idea of the AI. */
export function AddChannelAddress({ flow, productId, blocked, engineLabel }: { flow: AddChannelFlow; productId: string; blocked: Blocked | null; engineLabel: string | undefined }) {
  const { info, account, address } = flow
  return (
    <section className={`add-step${info && account ? '' : ' off'}`} aria-labelledby="add-step-address">
      <h3 id="add-step-address">{addressLabel(info) === 'Community' ? '3. Which community?' : '3. Which address?'}</h3>
      <AddressFields flow={flow} />
      <FindPlace flow={flow} blocked={blocked} engineLabel={engineLabel} />
      <Ideas flow={flow} />
      <AddressNotes flow={flow} />
      {account && needsSiteProfile(info, address) && <PrepareSiteProfile key={`${account.id}|${address}`} productId={productId} accountId={account.id} url={address} />}
    </section>
  )
}

/** An account that works through the platform's API may take another address than a browser account does: its own example and hint are shown. */
function apiAddress({ info, account }: AddChannelFlow): { example: string; hint: string } | undefined {
  return account?.access === 'api' ? info?.api?.channel : undefined
}

/** What is said under the address: how it was read, whose it is, or what the platform takes. */
function addressHint(flow: AddChannelFlow): string | undefined {
  const { info, address, ownAddress, field } = flow
  if (address !== field.target.trim()) return `Address: ${address}.`
  if (ownAddress !== null && field.target === ownAddress) return ACCOUNT_ADDRESS_HINT
  return apiAddress(flow)?.hint ?? info?.hint
}

function AddressFields({ flow }: { flow: AddChannelFlow }) {
  const { info, account, field, placeChannel, name, setName } = flow
  const disabled = !info || !account
  return (
    <>
      <Field label={addressLabel(info)} hint={addressHint(flow)}>
        <input
          className="input"
          value={field.target}
          ref={field.inputRef}
          onChange={(e) => field.type(e.target.value)}
          placeholder={apiAddress(flow)?.example ?? addressExample(info)}
          disabled={disabled}
          data-testid="connect-target"
        />
      </Field>
      {placeChannel && (
        <Hint tone="warn" data-testid="add-place-channel">
          This account already has a channel in this product: <span data-no-i18n>{channelDisplayName(placeChannel)}</span>. If it is the same place under another address, open that channel instead: a second one would show and post the same things twice.
        </Hint>
      )}
      <Field label="Display name (optional)" hint="Only for you, e.g. Astrology Beginners Group. Leave empty to show the address; you can rename it anytime.">
        <input
          className="input"
          value={name}
          maxLength={CHANNEL_NAME_LIMIT}
          onChange={(e) => setName(e.target.value)}
          placeholder="Readable name for lists and calendar"
          disabled={disabled}
          data-testid="connect-name"
        />
      </Field>
    </>
  )
}

/** What to know about the address in the field: that it came from an idea, and that another login of the product is already there. */
function AddressNotes({ flow }: { flow: AddChannelFlow }) {
  const { fromIdea } = flow.field
  return (
    <>
      {fromIdea && (
        <div className="note" data-testid="connect-from-idea">
          Filled in from the idea: {fromIdea}. Check it, then press Connect channel. Nothing is connected until you do.
        </div>
      )}
      {flow.otherLoginThere && (
        <div className="note" data-testid="one-login-speaks">
          {ONE_LOGIN_SPEAKS}
        </div>
      )}
    </>
  )
}
