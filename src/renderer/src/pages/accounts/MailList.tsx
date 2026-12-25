import type { MailMessage, PlatformInfo } from '../../../../shared/types'
import { Badge, formatTime } from '../../ui'
import { platformLabel } from '../channels/model'

export function MailList({ messages, selectedId, platforms, onSelect }: { messages: MailMessage[]; selectedId: string | null; platforms: PlatformInfo[]; onSelect: (messageId: string) => void }) {
  return (
    <div className="posts-list" role="listbox" aria-label="Mail messages" data-testid="mail-list">
      {messages.map((message) => (
        <MailRow key={message.id} message={message} selected={message.id === selectedId} platforms={platforms} onSelect={() => onSelect(message.id)} />
      ))}
    </div>
  )
}

function MailRow({ message, selected, platforms, onSelect }: { message: MailMessage; selected: boolean; platforms: PlatformInfo[]; onSelect: () => void }) {
  return (
    <button
      type="button"
      role="option"
      aria-selected={selected}
      className={`posts-row${selected ? ' selected' : ''}`}
      onClick={onSelect}
      data-testid={`mail-row-${message.id}`}
      data-unread={message.unread ? 'true' : 'false'}
    >
      <span className="posts-row-main">
        <span className="posts-row-top">
          <span className="posts-row-title" style={{ fontWeight: message.unread ? 'var(--fw-semibold)' : 'var(--fw-regular)' }}>
            {message.subject}
          </span>
          {message.unread && <Badge tone="info">New</Badge>}
        </span>
        <span className="posts-row-line">
          {message.fromAddress || 'Unknown sender'}
          {message.accountLabel ? ` · ${message.accountLabel}` : ''}
          {message.platform ? ` (${platformLabel(message.platform, platforms)})` : ''}
        </span>
        <span className="posts-row-line posts-row-when">
          {formatTime(message.receivedAt)}
          {message.preview ? ` · ${message.preview}` : ''}
        </span>
      </span>
    </button>
  )
}
