// How the mail services reach a mailbox: the saved passwords, opened only at the moment of use, and the IMAP connection made from them.
// A password read here goes to the mail server or the provider's sign-in page only: never to a log, an answer of the API or the AI.

import { ApiError } from '../../shared/api'
import type { Mailbox } from '../../shared/types'
import { vaultUnavailableText } from '../../shared/vault-message'
import type { Core } from '../core'
import { SecretOpenError, type ImapConfig, type MailPort } from '../ports'
import { mailboxPasswordKey, mailboxWebPasswordKey } from '../vault'

export class MailboxSecrets {
  constructor(private readonly core: Core) {}

  requireMailPort(): MailPort {
    if (!this.core.mail) throw new ApiError('unavailable', 'IMAP mail reading is not available in this environment.')
    return this.core.mail
  }

  async requireVaultAvailable(): Promise<void> {
    if (await this.core.secrets.available()) return
    this.core.events.changed('accounts')
    throw new ApiError('vault_unavailable', vaultUnavailableText(this.core.secrets.blocked() ?? 'no_keychain'))
  }

  private async secretOf(key: string, label: string, address: string): Promise<string | null> {
    try {
      return await this.core.secrets.get(key)
    } catch (error) {
      if (!(error instanceof SecretOpenError)) throw error
      this.core.events.changed('accounts')
      const why = error.blocked ? vaultUnavailableText(error.blocked) : `The saved ${label} of ${address} cannot be opened with this keychain. Save it again.`
      throw new ApiError('vault_unavailable', why)
    }
  }

  /** The optional password of the provider's website; null when none is saved. */
  webPassword(mailbox: Mailbox): Promise<string | null> {
    return this.secretOf(mailboxWebPasswordKey(mailbox.id), 'webmail login password', mailbox.address)
  }

  async imapConfigOf(mailbox: Mailbox): Promise<ImapConfig> {
    if (!mailbox.imapHost) throw new ApiError('invalid_state', `IMAP host is not configured for ${mailbox.address}.`)
    const password = await this.secretOf(mailboxPasswordKey(mailbox.id), 'IMAP password', mailbox.address)
    if (!password) throw new ApiError('invalid_state', `No IMAP app password is saved for ${mailbox.address}. Save one in Settings first.`)
    return {
      host: mailbox.imapHost,
      port: mailbox.imapPort,
      secure: mailbox.imapSecure,
      user: mailbox.imapUser || mailbox.address,
      password
    }
  }
}
