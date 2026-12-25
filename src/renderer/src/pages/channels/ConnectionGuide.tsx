import { KIND_NOT_SAID, guideSteps } from '../../../../shared/connection-guide'
import type { Account, GuideStep, PlatformInfo } from '../../../../shared/types'
import { call, useAction } from '../../hooks'
import { ErrorNote } from '../../ui'
import { AccountBlock } from './AccountBlock'
import { OpenAccountBrowser } from './OpenAccountBrowser'
import './channels.css'

/** One step, and the button that opens its page. It says so when the page opens in another account's browser than the one being connected. */
function GuideStepItem({ account, target, step, openTestId, browserTestId }: { account: Account; target: Account; step: GuideStep; openTestId: string; browserTestId: string }) {
  return (
    <li>
      <span>{step.text}</span>
      {step.url && (
        <div className="row">
          <OpenAccountBrowser account={target} label={step.link ?? 'Open the page'} open={() => call('accounts.openBrowser', { accountId: target.id, url: step.url })} testId={openTestId} />
          {target.id !== account.id && (
            <span className="muted small row-note" data-testid={browserTestId}>
              opens in {target.label}
            </span>
          )}
        </div>
      )}
    </li>
  )
}

/**
 * The steps of a connection, numbered (DEC-074). A step with an address has a button that opens that page in the account's own browser, signed
 * in as the account: the owner only fills in what the site asks. Nothing is filled in or pressed for the owner.
 */
export function GuideSteps({
  account,
  browserAccount,
  browserForUrl,
  steps,
  testId
}: {
  account: Account
  browserAccount?: Account
  /** Optional per-URL browser selector so Meta Developer links stay in the developer Facebook browser while Instagram/Threads links open in their own business account browser. */
  browserForUrl?: (url: string) => Account
  steps: GuideStep[]
  testId: string
}) {
  return (
    <ol className="guide-steps" data-testid={testId}>
      {steps.map((step, index) => (
        <GuideStepItem
          key={step.text}
          account={account}
          target={step.url && browserForUrl ? browserForUrl(step.url) : (browserAccount ?? account)}
          step={step}
          openTestId={`${testId}-open-${index}`}
          browserTestId={`${testId}-browser-${index}`}
        />
      ))}
    </ol>
  )
}

/** The line under the title: what the steps are for, or (where the platform has kinds of account) what the chosen kind is. */
function guideSummary(info: PlatformInfo | undefined, account: Account, steps: GuideStep[]): string {
  const kinds = info?.kinds ?? []
  if (kinds.length > 0) return kinds.find((k) => k.id === account.kind)?.hint ?? 'Say what kind of account it is: the steps depend on it.'
  return `The steps for ${info?.label ?? 'this platform'}.${steps.some((s) => s.url) ? ' Each button opens the page in this account’s own browser.' : ''}`
}

/**
 * How this account is connected (DEC-074): the kind of the account, asked where the platform has more than one, and the steps for that kind.
 * The first block of the Sign-in tab of an account that works in its browser; an account that works through an API shows the same steps
 * above the field of its key.
 */
export function ConnectionGuide({ account, info }: { account: Account; info: PlatformInfo | undefined }) {
  const [setKind, setting] = useAction((kind: string | null) => call('accounts.setKind', { accountId: account.id, kind }))
  const steps = guideSteps(info, account)
  const kinds = info?.kinds ?? []
  if (steps.length === 0) return null
  return (
    <AccountBlock
      title="How to connect this account"
      testId={`connection-guide-${account.id}`}
      summary={guideSummary(info, account, steps)}
      actions={
        kinds.length > 0 && (
          <select className="input" aria-label="Kind of account" value={account.kind ?? ''} onChange={(e) => void setKind(e.target.value === '' ? null : e.target.value)} disabled={setting.busy} data-testid={`account-kind-${account.id}`}>
            <option value="">{KIND_NOT_SAID}</option>
            {kinds.map((k) => (
              <option key={k.id} value={k.id}>
                {k.label}
              </option>
            ))}
          </select>
        )
      }
    >
      <GuideSteps account={account} steps={steps} testId={`guide-steps-${account.id}`} />
      <ErrorNote error={setting.error} />
    </AccountBlock>
  )
}
