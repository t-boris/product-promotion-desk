import type { Account, PlatformInfo } from '../../../../shared/types'
import { accountsNewHref } from '../../route'
import { Field, Hint } from '../../ui'
import type { AccountChoices } from './add-channel'
import { accountOptionLabel } from './model'
import type { AddChannelFlow } from './useAddChannel'

interface AccountStepProps {
  flow: AddChannelFlow
  productId: string
  platforms: PlatformInfo[]
  /** Whether the library holds any account at all. */
  anyAccounts: boolean
  /** How the flow's main action is drawn: adding an account is that action while there is none. */
  mainVariant: 'primary' | 'ghost'
}

/** Step 2 of adding a channel: the account the platform is reached through, chosen for the owner when there is one, or where to add it. */
export function AddChannelAccount(props: AccountStepProps) {
  const { info, alsoServes } = props.flow
  return (
    <section className={`add-step${info ? '' : ' off'}`} aria-labelledby="add-step-account">
      <h3 id="add-step-account">2. Which account?</h3>
      {info ? <AccountOfPlatform {...props} info={info} /> : <p className="muted small">Choose the platform first.</p>}
      {alsoServes.length > 0 && (
        <div className="note warn" data-testid="share-notice">
          <p>
            This account also serves {alsoServes.map((n) => `“${n}”`).join(', ')}. That is allowed, but it has one set of limits for all its channels, only one party (you or the app) controls its browser at a time, and a platform may see one account promoting several things as spam.
          </p>
        </div>
      )}
    </section>
  )
}

function AccountOfPlatform({ flow, info, productId, platforms, anyAccounts, mainVariant }: AccountStepProps & { info: PlatformInfo }) {
  const { account, choices } = flow
  const newAccountHref = accountsNewHref(undefined, productId, info.platform)
  if (account === undefined) {
    return (
      <div className="stack" data-testid="add-no-account">
        <Hint>
          {anyAccounts ? `There is no ${info.label} account yet.` : 'There is no account yet.'} A channel is reached through an account of its platform.
        </Hint>
        <div className="row">
          <a className={`btn btn-${mainVariant}`} href={newAccountHref} data-testid="add-account-link">
            Add an account for {info.label}
          </a>
        </div>
      </div>
    )
  }
  return (
    <>
      {choices.mine.length + choices.others.length > 1 ? (
        <AccountSelect choices={choices} value={account.id} onChoose={flow.setAccountId} platforms={platforms} />
      ) : (
        <p data-testid="add-account-one">
          <strong>{accountOptionLabel(account, platforms)}</strong> <span className="muted small">is the only {info.label} account, so it is used.</span>
        </p>
      )}
      <p className="small">
        <a href={newAccountHref} data-testid="add-account-another">
          Add another account for {info.label}
        </a>
      </p>
    </>
  )
}

/** The accounts that can serve the channel: the product's own first, the rest of the library after them. */
function AccountSelect({ choices, value, onChoose, platforms }: { choices: AccountChoices; value: string; onChoose: (accountId: string) => void; platforms: PlatformInfo[] }) {
  const { mine, others } = choices
  return (
    <Field label="Account">
      <select className="input" value={value} onChange={(e) => onChoose(e.target.value)} data-testid="connect-account">
        <AccountGroup label={others.length > 0 ? 'Used by this product' : 'Accounts'} accounts={mine} platforms={platforms} />
        <AccountGroup label={mine.length > 0 ? 'Other accounts of the library' : 'Accounts'} accounts={others} platforms={platforms} />
      </select>
    </Field>
  )
}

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
