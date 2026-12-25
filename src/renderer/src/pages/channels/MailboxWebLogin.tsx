import { guessImapPreset, mailboxLoginTarget, mailboxPrefersPlainBrowser } from '../../../../shared/mail'
import { Button, Field, Hint, More } from '../../ui'
import { CopyButton } from './CopyButton'
import type { MailboxGuideProps } from './MailboxGuide'

/**
 * The login password of the webmail, kept in the vault if the owner wants. A provider that refuses embedded browsers is signed in to by hand in
 * Chrome, so there the password is only copied; for the others the application fills it in.
 */
export function MailboxWebLogin({ mailbox, webmail, web, busy }: MailboxGuideProps) {
  const plainBrowser = mailboxPrefersPlainBrowser(mailbox)
  const canSignIn = mailboxLoginTarget(webmail) !== null
  return (
    <More label={loginTitle(plainBrowser, mailbox.hasWebPassword)}>
      <div className="stack" style={{ gap: 'var(--space-2)' }} data-testid={`mailbox-web-login-${mailbox.id}`}>
        <Hint>{loginHint(plainBrowser)}</Hint>
        <PasswordToSave mailbox={mailbox} web={web} busy={busy} />
        <div className="row" style={{ flexWrap: 'wrap', gap: 'var(--space-2)' }}>
          {canSignIn && (plainBrowser || mailbox.hasWebPassword) && <SignInButton mailbox={mailbox} web={web} busy={busy} />}
          <CopyButton text={mailbox.address} label="Copy e-mail" testId={`mailbox-copy-email-${mailbox.id}`} />
          {mailbox.hasWebPassword && <SavedPasswordButtons mailbox={mailbox} web={web} busy={busy} />}
        </div>
        {mailbox.hasWebPassword && !canSignIn && <Hint>{NO_SIGN_IN_ADDRESS}</Hint>}
        {web.note && (
          <p className="muted small" data-testid={`mailbox-web-signin-note-${mailbox.id}`}>
            {web.note}
          </p>
        )}
      </div>
    </More>
  )
}

function loginTitle(plainBrowser: boolean, saved: boolean): string {
  if (plainBrowser) return saved ? 'Saved webmail login password (for copying into Chrome)' : 'Optional: store webmail login password in vault for quick copy'
  return saved ? 'Mailbox browser & saved web login password' : 'Optional: save webmail login password to sign in automatically'
}

function loginHint(plainBrowser: boolean): string {
  return plainBrowser
    ? 'Separate from the IMAP app password below. Stored only in your encrypted system keychain vault — copy it with one click when signing into Google/Apple in the dedicated Chrome window.'
    : 'Separate from the IMAP app password below. Stored only in your encrypted system keychain vault — lets the app fill in your login on the provider’s HTTPS page inside this mailbox’s browser, then hands the window to you for any 2-Step Verification.'
}

/** Said when a login password is saved and there is no page to use it on. */
const NO_SIGN_IN_ADDRESS = 'Enter an https:// Webmail URL below so the app knows where to sign in.'

type LoginPartProps = Omit<MailboxGuideProps, 'webmail'>

function PasswordToSave({ mailbox, web, busy }: LoginPartProps) {
  return (
    <div className="row" style={{ flexWrap: 'wrap', gap: 'var(--space-2)', alignItems: 'flex-end' }}>
      <div style={{ flex: '1 1 280px', maxWidth: 420 }}>
        <Field label={mailbox.hasWebPassword ? 'Replace webmail login password' : 'Webmail login password'}>
          <input
            className="input"
            type="password"
            value={web.password}
            onChange={(e) => web.setPassword(e.target.value)}
            placeholder={mailbox.hasWebPassword ? 'Leave blank to keep saved password' : 'Password for signing in on the web'}
            autoComplete="off"
            disabled={busy}
            data-testid={`mailbox-web-password-${mailbox.id}`}
          />
        </Field>
      </div>
      <Button variant="secondary" onClick={() => void web.save()} disabled={busy || web.password === ''} data-testid={`mailbox-web-password-save-${mailbox.id}`}>
        {web.saving.busy ? 'Saving…' : 'Save login password'}
      </Button>
    </div>
  )
}

function SignInButton({ mailbox, web, busy }: LoginPartProps) {
  const preset = guessImapPreset(mailbox.address)
  const label = preset?.requiresPlainBrowser ? `Open ${preset.label} sign-in in Chrome` : 'Sign in in browser'
  return (
    <Button variant="secondary" onClick={() => void web.signIn()} disabled={busy} data-testid={`mailbox-web-signin-${mailbox.id}`}>
      {web.signingIn.busy ? 'Opening…' : label}
    </Button>
  )
}

function SavedPasswordButtons({ mailbox, web, busy }: LoginPartProps) {
  return (
    <>
      <Button variant="quiet" onClick={() => void web.copyPassword()} disabled={busy} data-testid={`mailbox-web-password-copy-${mailbox.id}`}>
        Copy login password
      </Button>
      <Button variant="quiet" className="danger" onClick={() => void web.removePassword()} disabled={busy} data-testid={`mailbox-web-password-remove-${mailbox.id}`}>
        Remove login password
      </Button>
    </>
  )
}
