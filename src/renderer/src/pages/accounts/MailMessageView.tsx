import type { MailBodyView, MailMessage, PlatformInfo } from '../../../../shared/types'
import { Badge, Button, ErrorNote, Loading, formatTime } from '../../ui'
import { CopyButton } from '../channels/CopyButton'
import { platformLabel } from '../channels/model'
import type { MailActions } from './useMailActions'

/** One message: who sent it and to which address, what can be done with it, and its text once it is fetched. */
export function MailMessageView({
  message,
  platforms,
  body,
  reading,
  actions
}: {
  message: MailMessage
  platforms: PlatformInfo[]
  /** The text fetched last; it may still be the one of the message shown before. */
  body: MailBodyView | null
  reading: { busy: boolean; error: string | null }
  actions: MailActions
}) {
  return (
    <div
      className="pane stack"
      style={{
        flex: 1,
        minHeight: 0,
        overflowY: 'auto',
        padding: 'var(--space-3) var(--space-4)',
        background: 'var(--surface-1)',
        border: '1px solid var(--line)',
        borderRadius: 'var(--radius-lg)'
      }}
    >
      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'flex-start', gap: 'var(--space-2)' }}>
        <MessageHead message={message} platforms={platforms} />
        <MessageActions message={message} actions={actions} />
      </div>

      {reading.busy && <Loading what="Fetching message body over IMAP…" />}
      {reading.error && <ErrorNote error={reading.error} />}

      {body && body.message.id === message.id && (
        <>
          {(body.codes.length > 0 || body.links.length > 0) && <VerificationBox message={message} body={body} actions={actions} />}
          <MessageText text={body.text} />
        </>
      )}
    </div>
  )
}

function MessageHead({ message, platforms }: { message: MailMessage; platforms: PlatformInfo[] }) {
  return (
    <div className="stack" style={{ gap: 'var(--space-half)', minWidth: 0 }}>
      <h3 style={{ margin: 0 }} data-testid="mail-detail-subject">
        {message.subject}
      </h3>
      <div className="muted small">
        From <strong>{message.fromAddress || 'Unknown'}</strong> → <code>{message.toAddress}</code> · {formatTime(message.receivedAt)}
      </div>
      {message.accountLabel && (
        <div className="row" style={{ gap: 'var(--space-1)' }}>
          <Badge>{message.accountLabel}</Badge>
          {message.platform && <Badge>{platformLabel(message.platform, platforms)}</Badge>}
        </div>
      )}
    </div>
  )
}

function MessageActions({ message, actions: { markRead, marking, openWebmail, openingWebmail } }: { message: MailMessage; actions: MailActions }) {
  return (
    <div className="row" style={{ gap: 'var(--space-1)', flexWrap: 'wrap' }}>
      <Button
        variant="quiet"
        onClick={() => void markRead(message.id, !message.unread)}
        disabled={marking.busy}
        data-testid="mail-toggle-read"
      >
        {message.unread ? 'Mark read' : 'Mark unread'}
      </Button>
      {message.webmailUrl && (
        <Button
          variant="secondary"
          onClick={() => void openWebmail(message.mailboxId, message.webmailUrl as string)}
          disabled={openingWebmail.busy}
          data-testid="mail-open-webmail"
        >
          Open in webmail
        </Button>
      )}
    </div>
  )
}

function MessageText({ text }: { text: string }) {
  return (
    <pre
      style={{
        margin: 0,
        whiteSpace: 'pre-wrap',
        wordBreak: 'break-word',
        fontFamily: 'inherit',
        fontSize: 'var(--fs-body)',
        lineHeight: 1.5,
        background: 'var(--surface-2)',
        padding: 'var(--space-3)',
        borderRadius: 'var(--radius-md)'
      }}
      data-testid="mail-body-text"
    >
      {text || '(Empty plain-text body)'}
    </pre>
  )
}

/** The codes and the links found in the text, ready to copy or to open. */
function VerificationBox({ message, body, actions: { openVerificationLink, openingVerificationLink } }: { message: MailMessage; body: MailBodyView; actions: MailActions }) {
  return (
    <div className="note good stack" style={{ gap: 'var(--space-2)' }} data-testid="mail-verification-box">
      <strong>Verification details found (not stored on disk)</strong>
      {body.codes.length > 0 && <FoundCodes codes={body.codes} />}
      {body.links.length > 0 && <FoundLinks links={body.links} opening={openingVerificationLink.busy} onOpen={(link) => void openVerificationLink(message, link)} />}
    </div>
  )
}

function FoundCodes({ codes }: { codes: string[] }) {
  return (
    <div className="row" style={{ flexWrap: 'wrap', gap: 'var(--space-2)' }}>
      {codes.map((code) => (
        <span key={code} style={{ display: 'inline-flex', alignItems: 'center', gap: 'var(--space-1)' }}>
          <code style={{ fontSize: 'var(--fs-section)', fontWeight: 'var(--fw-semibold)' }} data-testid={`mail-code-${code}`}>
            {code}
          </code>
          <CopyButton text={code} testId={`mail-code-copy-${code}`} />
        </span>
      ))}
    </div>
  )
}

function FoundLinks({ links, opening, onOpen }: { links: string[]; opening: boolean; onOpen: (link: string) => void }) {
  return (
    <div className="stack" style={{ gap: 'var(--space-1)' }}>
      {links.map((link) => (
        <div key={link} className="row" style={{ gap: 'var(--space-2)', flexWrap: 'wrap' }}>
          <code style={{ wordBreak: 'break-all', flex: '1 1 240px' }}>{link}</code>
          <Button variant="secondary" onClick={() => onOpen(link)} disabled={opening}>
            Open in browser
          </Button>
          <CopyButton text={link} />
        </div>
      ))}
    </div>
  )
}
