import type { Account, BrowserChoice } from '../../../../shared/types'
import { useState } from 'react'
import { call, useAction, useQuery } from '../../hooks'
import { Button, ErrorNote, Hint, SegmentedControl } from '../../ui'
import { browserSwitchReason } from '../accounts/account-browser-reason'
import { AccountBlock } from './AccountBlock'

const BROWSER_LABEL: Record<BrowserChoice, string> = { internal: 'Internal', chrome: 'Google Chrome' }
const BROWSER_NOTE: Record<BrowserChoice, string> = {
  internal: 'The app’s own browser; every operation on this account uses it.',
  chrome: 'Your installed Google Chrome, in a window of its own with a profile of its own for this account; every operation on this account uses it.'
}
const API_BROWSER_NOTE: Record<BrowserChoice, string> = {
  internal: 'The app’s own browser; companion browser windows opened for this account use it.',
  chrome: 'Your installed Google Chrome, in a window and profile of its own; companion browser windows opened for this account use it.'
}

/** The browser being chosen for an account, the switch that applies it, and why it cannot be applied now. */
function useBrowserSwitch(account: Account) {
  const state = useQuery('accounts.browser', { accountId: account.id }, ['accounts'])
  const agent = useQuery('agent.state', { accountId: account.id }, ['accounts'])
  // What the control shows: the choice being made, or the account's own browser when none is being made (or it was just applied).
  const [picked, setPicked] = useState<BrowserChoice | null>(null)
  const shown = picked !== null && picked !== account.browser ? picked : account.browser
  const [apply, applying] = useAction(async () => {
    await call('accounts.setBrowser', { accountId: account.id, browser: shown })
    setPicked(null)
  })
  // Opening a window takes nothing from the AI (DEC-038); the switch is refused while the AI works, after Take control, and while a window of
  // the owner's is open (the switch would close it). The core decides; the screen says which one before the click.
  const reason = browserSwitchReason(agent.data?.status === 'running', state.data)
  return { shown, setPicked, apply, applying, reason, chromeMissing: state.data?.chromeFound === false }
}

/**
 * The browser an account works in (DEC-026): the app's own (the default) or the installed Google Chrome. It is a setting of the account, not
 * a step: the sign-in of an account is kept in the browser it was made in, so after a switch the account signs in again in the other one.
 * Changed only while the switch closes nothing and stops nobody (the AI is not working on the account, control of its page was not taken, no window
 * of the owner's is open); the reason is said beside it.
 * A switch signs the account out and closes its Chrome, so the control only chooses and a button applies it: an arrow key between the two
 * segments never changes anything by itself.
 */
export function AccountBrowser({ account }: { account: Account }) {
  const change = useBrowserSwitch(account)
  const byApi = account.access === 'api'
  return (
    <AccountBlock
      title="Browser"
      testId={`account-browser-${account.id}`}
      summary={
        <span data-testid={`account-browser-state-${account.id}`}>
          <strong>{BROWSER_LABEL[account.browser]}</strong> <span className="muted">· {(byApi ? API_BROWSER_NOTE : BROWSER_NOTE)[account.browser]}</span>
        </span>
      }
    >
      <BrowserPicker account={account} change={change} />
      <p className="muted small" data-testid={`account-browser-note-${account.id}`}>
        {byApi
          ? 'Your API connection stays active when you switch browsers. Only the companion browser windows opened for this account use this browser choice. Chrome opens its own window.'
          : 'The sign-in of an account is kept in the browser it was made in. After you switch, the account signs in again in the other browser; the one in this browser stays where it is. Chrome opens its own window.'}
      </p>
      <ErrorNote error={change.applying.error} />
    </AccountBlock>
  )
}

function BrowserPicker({ account, change }: { account: Account; change: ReturnType<typeof useBrowserSwitch> }) {
  const { shown, setPicked, apply, applying, reason, chromeMissing } = change
  const locked = reason !== null || applying.busy
  const said = reason ?? (chromeMissing ? 'Google Chrome was not found on this Mac.' : null)
  return (
    <div className="pick-row">
      <SegmentedControl<BrowserChoice>
        label="Browser of this account"
        name={`browser-${account.id}`}
        testIdPrefix={`account-browser-${account.id}-`}
        value={shown}
        disabled={locked}
        describedBy={said ? `account-browser-reason-${account.id}` : undefined}
        options={[
          { value: 'internal', label: BROWSER_LABEL.internal },
          { value: 'chrome', label: BROWSER_LABEL.chrome, disabled: chromeMissing }
        ]}
        onChange={setPicked}
      />
      {shown !== account.browser && (
        <Button onClick={() => void apply()} disabled={locked} data-testid={`account-browser-apply-${account.id}`}>
          {applying.busy ? 'Switching…' : `Use ${BROWSER_LABEL[shown]}`}
        </Button>
      )}
      {said && (
        <Hint id={`account-browser-reason-${account.id}`} data-testid={`account-browser-reason-${account.id}`}>
          {said}
        </Hint>
      )}
    </div>
  )
}
