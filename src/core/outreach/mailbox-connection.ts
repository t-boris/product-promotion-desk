// The connection of the working mailbox (REQ-030, REQ-032, REQ-035): signing in for reading, the separate permission to write drafts, and the one
// door every read and write goes through, which checks each time that this is still the product's mailbox.
import { ApiError } from '../../shared/api'
import type { MailboxView } from '../../shared/outreach'
import { translateText } from '../../shared/i18n/translate'
import type { Id } from '../../shared/types'
import { parseEmail } from '../channels/mailboxes'
import { outreachMailboxKey } from '../vault'
import type { OutreachBase } from './base'
import { MailError, type MailArea, type MailLogin, type MailSession } from './mail-port'
import type { MailboxData } from './store'

const PLACES: Record<MailArea, string> = { sent: 'Sent mail', drafts: 'Drafts', all: 'The archive and read messages', spam: 'Spam' }
/** The places a mailbox does not offer, in the words the owner sees. */
export const missingPlaces = (areas: MailArea[]): string[] => areas.map((area) => PLACES[area])

export interface ConnectInput { expected: string; account: string; password: string; alias: boolean }
export type MailWork<T> = (session: MailSession, own: string[], mailbox: MailboxData) => Promise<T>

function loginOf(input: ConnectInput): { expected: string; account: string; password: string } {
  const expected = parseEmail(input.expected, 'The expected sender address')
  const account = parseEmail(input.account, 'The Gmail account')
  const password = typeof input.password === 'string' ? input.password.replace(/\s+/g, '') : ''
  if (!password) throw new ApiError('invalid_input', 'Paste the app password of this Gmail account.')
  return { expected, account, password }
}

export class MailboxConnection {
  /** `forgetFound`: drops what was found in the mailbox that was connected before. */
  constructor(private readonly base: OutreachBase, private readonly forgetFound: () => void) {}
  private get store(): OutreachBase['store'] { return this.base.store }
  private get core(): OutreachBase['core'] { return this.base.core }

  view(productId: Id): MailboxView {
    const { told: _told, ...mailbox } = this.store.mailbox(productId)
    return { ...mailbox, cloudOn: (this.core.services.desk?.copies?.role() ?? 'off') !== 'off' }
  }

  /**
   * Signs in with an app password and turns on reading only. The account the provider lets in must be the expected sender, or the owner named the
   * expected address as its alias; otherwise it stops before a single letter is read and the password is not kept.
   */
  async connect(rawProduct: Id, input: ConnectInput): Promise<void> {
    const productId = this.base.product(rawProduct)
    const { expected, account, password } = loginOf(input)
    if (!this.base.mail) throw new ApiError('unavailable', 'The mailbox cannot be reached from here.')
    const before = this.store.mailbox(productId)
    if (account !== expected && !input.alias) this.refuse(productId, before, expected, account)
    const seen = await this.guard(productId, () => this.base.mail!.open({ user: account, password }, async (session) => ({ account: session.account, missing: session.missing })), false)
    if (seen.account !== account) this.refuse(productId, before, expected, seen.account)
    // Another mailbox than before starts with reading alone: the choice about drafts was made for the other one.
    const same = before.connected === seen.account && before.state !== 'none' && before.state !== 'wrong'
    if (!same) this.leaveOther(productId)
    await this.core.secrets.set(outreachMailboxKey(productId), password)
    this.store.setMailbox(productId, { state: 'connected', expected, connected: seen.account, alias: account === expected ? '' : expected, drafts: same && before.drafts, missing: missingPlaces(seen.missing), error: null, since: this.store.now(), told: null })
    this.checkAgain(productId)
    this.core.log.info('outreach', 'The working mailbox was connected for reading.')
    this.base.changed()
  }
  /** The campaigns that watch for answers do not wait for their next time once the mailbox is open again. */
  private checkAgain(productId: Id): void {
    for (const c of this.store.campaigns(productId)) if (c.watch.enabled) this.store.setWatch({ productId, campaignId: c.id }, { error: null, failures: 0, nextAt: this.store.now() })
  }
  /** What was read in the other mailbox says nothing about this one: work in it stops, and reading starts again from the first letter. */
  private leaveOther(productId: Id): void {
    this.stopMail(productId)
    for (const c of this.store.campaigns(productId)) this.store.setWatch({ productId, campaignId: c.id }, { checkedTo: null, checkedFrom: null, lastSuccessAt: null })
    this.forgetFound()
  }
  private stopMail(productId: Id): void {
    for (const c of this.store.campaigns(productId)) {
      const kind = this.base.jobs.get(c.id)?.job.kind
      if (kind === 'check' || kind === 'drafts') this.base.stop(c.id)
    }
  }
  /** Another mailbox than the expected one is open: it is noted, and nothing more is done with it. */
  private refuse(productId: Id, before: MailboxData, expected: string, connected: string): never {
    // A mailbox that works stays connected: only an attempt was wrong.
    if (before.state !== 'connected') this.store.setMailbox(productId, { state: 'wrong', expected, connected, alias: '', drafts: false, error: null })
    this.base.changed()
    throw new ApiError('wrong_account', `Another mailbox is open: ${connected}. Expected ${expected}. No correspondence was read.`)
  }

  setDrafts(rawProduct: Id, enabled: boolean): void {
    const productId = this.base.product(rawProduct)
    if (enabled && this.store.mailbox(productId).state !== 'connected') throw new ApiError('invalid_state', 'Connect the mailbox for reading first.')
    this.store.setMailbox(productId, { drafts: enabled })
    this.core.log.info('outreach', enabled ? 'Writing the application\'s own drafts was turned on.' : 'Writing drafts was turned off.')
    this.base.changed()
  }

  disconnect(rawProduct: Id): void {
    const productId = this.base.product(rawProduct)
    this.stopMail(productId)
    this.core.secrets.delete(outreachMailboxKey(productId))
    this.store.setMailbox(productId, { state: 'off', drafts: false, error: null, told: null })
    this.core.log.info('outreach', 'The working mailbox was disconnected and its password deleted here. Nothing changed in the mailbox.')
    this.base.changed()
  }

  /** Signs in and checks again, at every read and write, that this is the product's mailbox (REQ-030). */
  async open<T>(ref: { productId: Id }, work: MailWork<T>): Promise<T> {
    const mailbox = this.store.mailbox(ref.productId)
    if (mailbox.state === 'lost') throw new ApiError('access_lost', 'Gmail no longer lets the application in. Connect the mailbox again.')
    if (mailbox.state !== 'connected' || !this.base.mail) throw new ApiError('not_connected', 'Connect the working mailbox first.')
    const password = await this.core.secrets.get(outreachMailboxKey(ref.productId))
    if (!password) throw new ApiError('not_connected', 'The password of the mailbox is not on this computer. Connect the mailbox again.')
    const login: MailLogin = { user: mailbox.connected, password }
    return this.guard(ref.productId, () => this.base.mail!.open(login, async (session) => {
      const now = this.store.mailbox(ref.productId)
      if (session.account !== mailbox.connected || now.state !== 'connected' || now.connected !== mailbox.connected) throw new MailError('stopped', 'The mailbox was changed while it was in use. Nothing more was read or written.')
      return work(session, [...new Set([mailbox.connected, mailbox.expected])], mailbox)
    }), true)
  }

  private async guard<T>(productId: Id, work: () => Promise<T>, keep: boolean): Promise<T> {
    try {
      return await work()
    } catch (error) {
      if (keep && error instanceof MailError && error.kind === 'access') this.lost(productId, error.message)
      if (error instanceof MailError) throw new ApiError(error.kind === 'access' ? 'access_lost' : error.kind === 'busy' ? 'busy' : 'mail_failed', error.message)
      throw error
    }
  }
  /** One warning for one unresolved loss of access, however many checks run into it (REQ-035). */
  private lost(productId: Id, reason: string): void {
    const before = this.store.mailbox(productId)
    this.store.setMailbox(productId, { state: 'lost', error: reason, told: 'lost' })
    if (before.told === 'lost') return
    const { language } = this.core.settings.app()
    this.base.notify({
      id: `outreach-access:${productId}:${this.store.now()}`, kind: 'attention', title: `${this.core.repos.product(productId).name}: ${translateText('The working mailbox needs you', language)}`,
      body: translateText('Gmail no longer lets the application in, so answers are not checked.', language), hash: `#/outreach?product=${encodeURIComponent(productId)}`
    })
    this.base.changed()
  }
}
