// The working mailbox of a product (REQ-030, REQ-031): a connection of its own beside the read-only mail channel. It reads the campaign's
// correspondence and, by a separate choice of the owner, writes and replaces the application's own drafts. There is no command here that sends,
// forwards, marks or deletes anything else, so nothing that holds this port can do it.

export interface MailLogin {
  /** The account the provider is asked for. */
  user: string
  password: string
}

export type MailArea = 'sent' | 'drafts' | 'all' | 'spam'

export interface MailItem {
  uid: number
  /** The provider's own ids (Gmail); null when it gives none. */
  gmailId: string | null
  threadId: string | null
  messageId: string | null
  inReplyTo: string | null
  references: string[]
  from: string
  fromName: string
  to: string[]
  toNames: string[]
  cc: string[]
  subject: string
  at: string
  /** The headers that say a program wrote the message, in lower case. */
  headers: Record<string, string>
  contentType: string
  /** The words of the message and of a delivery report, in memory only: never stored, logged or shown to a model. */
  text: string
}

export interface MailQuery {
  area: MailArea
  since?: string
  before?: string
  /** Any of these (they are joined with "or"); none means no message, never "all messages". */
  threads?: string[]
  from?: string[]
  to?: string[]
  messageIds?: string[]
  /** Without the words of the message the answer is quicker and holds less. */
  text?: boolean
  onProgress?: (read: number) => void
  signal?: AbortSignal
}

export interface NewDraft {
  from: string
  fromName: string
  to: string
  subject: string
  text: string
  messageId: string
  inReplyTo?: string | null
  references?: string[]
}

export interface MailSession {
  /** The account the provider let in, as it was asked for and accepted. */
  readonly account: string
  /** Areas this mailbox does not offer over IMAP. */
  readonly missing: MailArea[]
  find(query: MailQuery): Promise<MailItem[]>
  addDraft(draft: NewDraft): Promise<void>
  /** Moves one draft of the application to the mailbox's trash. */
  removeDraft(uid: number): Promise<void>
}

export interface OutreachMailPort {
  /** Signs in, runs `work` and signs out. Throws MailError. */
  open<T>(login: MailLogin, work: (session: MailSession) => Promise<T>): Promise<T>
}

export type MailErrorKind = 'access' | 'network' | 'busy' | 'refused' | 'stopped'
/** Why the mailbox could not be used, in words without any content of a message. */
export class MailError extends Error {
  constructor(readonly kind: MailErrorKind, message: string, options?: ErrorOptions) {
    super(message, options)
    this.name = 'MailError'
  }
}
