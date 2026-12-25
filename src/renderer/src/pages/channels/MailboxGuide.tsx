import { guessImapPreset, mailboxImapSteps, type ImapPreset } from '../../../../shared/mail'
import type { GuideStep } from '../../../../shared/types'
import { Button, Hint } from '../../ui'
import { CopyButton } from './CopyButton'
import type { MailboxSetupProps } from './MailboxSetup'
import { MailboxWebLogin } from './MailboxWebLogin'

export type MailboxGuideProps = Omit<MailboxSetupProps, 'imap'>

/** How to connect this provider, step by step, each page opened in the mailbox's own browser; the web login password can be kept here too. */
export function MailboxGuide({ mailbox, webmail, web, busy }: MailboxGuideProps) {
  const preset = guessImapPreset(mailbox.address)
  return (
    <div
      className="stack"
      style={{
        gap: 'var(--space-2)',
        padding: 'var(--space-3)',
        background: 'var(--surface-2)',
        borderRadius: 'var(--radius-md)',
        border: '1px solid var(--line)'
      }}
      data-testid={`mailbox-guide-${mailbox.id}`}
    >
      <strong>{preset ? `How to connect ${preset.label} (IMAP)` : 'How to connect IMAP'}</strong>
      <WhichBrowser preset={preset} address={mailbox.address} />
      <ol className="guide-steps" data-testid={`mailbox-guide-steps-${mailbox.id}`}>
        {mailboxImapSteps(webmail).map((step, index) => (
          <li key={step.text}>
            <span>{step.text}</span>
            {step.url && <StepPage step={step} url={step.url} place={`${mailbox.id}-${index}`} onOpen={(url) => void web.openBrowser(url)} busy={busy} />}
          </li>
        ))}
      </ol>
      <MailboxWebLogin mailbox={mailbox} webmail={webmail} web={web} busy={busy} />
    </div>
  )
}

function WhichBrowser({ preset, address }: { preset: ImapPreset | null; address: string }) {
  return (
    <Hint>
      {preset?.requiresPlainBrowser ? (
        <>
          {preset.label} blocks sign-in in embedded or automated browsers. Each button below opens a <strong>dedicated, non-automated Google Chrome window</strong> with an isolated profile for <strong>{address}</strong> (separate from your personal Chrome, other mailboxes, and social accounts).
        </>
      ) : (
        <>
          Each link below opens inside a dedicated browser session for <strong>{address}</strong>, separate from your other mailboxes and social accounts.
        </>
      )}
    </Hint>
  )
}

function StepPage({ step, url, place, onOpen, busy }: { step: GuideStep; url: string; place: string; onOpen: (url: string) => void; busy: boolean }) {
  return (
    <div className="row" style={{ gap: 'var(--space-1)', flexWrap: 'wrap' }}>
      <Button variant="secondary" onClick={() => onOpen(url)} disabled={busy} data-testid={`mailbox-guide-step-${place}`}>
        {step.link ?? 'Open page'}
      </Button>
      <CopyButton text={url} label="Copy link" testId={`mailbox-guide-copy-${place}`} />
    </div>
  )
}
