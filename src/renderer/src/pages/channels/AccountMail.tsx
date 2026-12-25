import type { VerificationLookup } from '../../../../shared/types'
import { Badge, Button } from '../../ui'
import { CopyButton } from './CopyButton'
import type { AccountMail } from './useAccountEmail'

/** What can be done with the mail of an account: how much is unread, a look for a verification code, and the way to the mail itself. */
export function MailBar({ accountId, mail, canCheckCodes, onOpenMail }: { accountId: string; mail: AccountMail; canCheckCodes: boolean; onOpenMail?: (accountId: string) => void }) {
  const { unread, checkCodes, checkingCodes } = mail
  if (!canCheckCodes && unread === 0) return null
  return (
    <div className="row" style={{ flexWrap: 'wrap', gap: 'var(--space-2)', marginTop: 'var(--space-2)' }} data-testid={`account-mail-bar-${accountId}`}>
      {unread > 0 && <Badge tone="info">{unread} unread</Badge>}
      {canCheckCodes && (
        <Button variant="secondary" onClick={() => void checkCodes()} disabled={checkingCodes.busy} data-testid={`account-check-code-${accountId}`}>
          {checkingCodes.busy ? 'Checking mail…' : 'Check verification code'}
        </Button>
      )}
      {onOpenMail && (
        <Button variant="quiet" onClick={() => onOpenMail(accountId)} data-testid={`account-open-mail-${accountId}`}>
          View mail
        </Button>
      )}
    </div>
  )
}

/** The messages with a code or a confirmation link that the last look found, or that there are none. */
export function CodesFound({ accountId, lookup, onOpenLink, opening }: { accountId: string; lookup: VerificationLookup; onOpenLink: (link: string) => void; opening: boolean }) {
  return (
    <div className="note stack" style={{ marginTop: 'var(--space-2)', gap: 'var(--space-1)' }} data-testid={`account-code-result-${accountId}`}>
      {lookup.matches.length === 0 ? (
        <span className="muted small">No verification code or confirmation link found in mail to {lookup.email} from the last 30 minutes.</span>
      ) : (
        lookup.matches.map((match) => <CodeMessage key={match.messageId} match={match} onOpenLink={onOpenLink} opening={opening} />)
      )}
    </div>
  )
}

function CodeMessage({ match, onOpenLink, opening }: { match: VerificationLookup['matches'][number]; onOpenLink: (link: string) => void; opening: boolean }) {
  return (
    <div className="stack" style={{ gap: 'var(--space-1)' }}>
      <div className="small">
        <strong>{match.subject}</strong> <span className="muted">from {match.fromAddress}</span>
      </div>
      {match.codes.length > 0 && (
        <div className="row" style={{ flexWrap: 'wrap', gap: 'var(--space-2)' }}>
          {match.codes.map((code) => (
            <Code key={code} code={code} />
          ))}
        </div>
      )}
      {match.links.length > 0 && (
        <div className="row" style={{ flexWrap: 'wrap', gap: 'var(--space-1)' }}>
          {match.links.slice(0, 2).map((link) => (
            <Button key={link} variant="secondary" onClick={() => onOpenLink(link)} disabled={opening}>
              Open confirmation link
            </Button>
          ))}
        </div>
      )}
    </div>
  )
}

function Code({ code }: { code: string }) {
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 'var(--space-1)' }}>
      <code style={{ fontWeight: 'var(--fw-semibold)' }}>{code}</code>
      <CopyButton text={code} />
    </span>
  )
}
