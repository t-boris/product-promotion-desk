import type { Id, MailMessage } from '../../../../shared/types'
import { call, useAction } from '../../hooks'

/** What the owner does with a message. The mail and its links open in the application's own browser, never in the system browser. */
export function useMailActions() {
  const [markRead, marking] = useAction(async (messageId: Id, unread: boolean) => {
    await call('mail.markRead', { messageId, unread })
  })
  const [openWebmail, openingWebmail] = useAction(async (targetMailboxId: Id, url: string) => {
    await call('mailboxes.openBrowser', { id: targetMailboxId, url })
  })
  const [openVerificationLink, openingVerificationLink] = useAction(async (msg: MailMessage, url: string) => {
    if (msg.accountId) await call('accounts.openAddress', { url, accountId: msg.accountId })
    else await call('mailboxes.openBrowser', { id: msg.mailboxId, url })
  })
  const error = marking.error ?? openingWebmail.error ?? openingVerificationLink.error
  return { markRead, marking, openWebmail, openingWebmail, openVerificationLink, openingVerificationLink, error }
}
export type MailActions = ReturnType<typeof useMailActions>
