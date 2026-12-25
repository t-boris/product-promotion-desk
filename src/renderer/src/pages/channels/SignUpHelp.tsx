import type { Account, PlatformInfo } from '../../../../shared/types'
import { Button } from '../../ui'
import { CopyButton } from './CopyButton'

interface SavedPassword {
  hasPassword: boolean
  vaultAvailable: boolean
  onCopy: () => void
  copying: boolean
}

/** What to do when the account does not exist on the platform yet: the steps of its registration page, or why there is none on the web. */
export function SignUpHelp({ account, info, password }: { account: Account; info: PlatformInfo; password: SavedPassword }) {
  return (
    <div className="stack well" data-testid={`signup-help-${account.id}`}>
      <strong className="small">No account on {info.label} yet?</strong>
      {info.signupUrl ? (
        <ol className="plain-lines" data-testid={`signup-steps-${account.id}`}>
          <li>Press “Let the AI create the account”, or do it yourself: “Create account on {info.label} myself” opens its registration page in this account’s own window.</li>
          <li>
            {account.email ? (
              <>
                Use the address <strong>{account.email}</strong> <CopyButton text={account.email} testId={`signup-copy-email-${account.id}`} />
              </>
            ) : (
              'Give the account an e-mail address first (step 3), then use it on the site.'
            )}
          </li>
          <li>
            <PasswordAdvice accountId={account.id} password={password} />
          </li>
          <li>Pass the site’s checks yourself (a CAPTCHA, a code sent to the e-mail). When you are in, close that window (“Close window” at its top): the app then checks the sign-in by itself.</li>
        </ol>
      ) : (
        <p className="muted small" data-testid={`signup-note-${account.id}`}>
          {info.signupNote}
        </p>
      )}
    </div>
  )
}

function PasswordAdvice({ accountId, password }: { accountId: string; password: SavedPassword }) {
  if (!password.vaultAvailable) return 'Choose a password yourself and keep it somewhere safe.'
  if (!password.hasPassword) return 'Save a password first (step 4), then use it on the site.'
  return (
    <>
      Use the saved password{' '}
      <Button onClick={password.onCopy} disabled={password.copying} data-testid={`signup-copy-password-${accountId}`}>
        Copy password
      </Button>{' '}
      <span className="muted small">(it leaves the clipboard in 30 seconds)</span>
    </>
  )
}
