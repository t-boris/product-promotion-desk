// The working mailbox of a campaign (REQ-030, REQ-032, REQ-033, REQ-034, REQ-035) as the rest of the work with companies sees it. Its parts: the
// connection, the letters the owner sent themselves, the check of answers, and what the owner says about a message.
import type { CampaignRef, ImportChoice, ImportSearch, MailboxView, SentCandidate } from '../../shared/outreach'
import { humanReplies } from '../../shared/outreach-metrics'
import type { Id } from '../../shared/types'
import { AnswersCheck, type WatchInput } from './answers-check'
import type { OutreachBase } from './base'
import { MailDecisions, type LabelInput } from './mail-decisions'
import { MailboxConnection, type ConnectInput, type MailWork } from './mailbox-connection'
import { SentLetters } from './sent-letters'

export class OutreachMailbox {
  private readonly connection: MailboxConnection
  private readonly sent: SentLetters
  private readonly answers: AnswersCheck
  private readonly decisions: MailDecisions

  constructor(private readonly base: OutreachBase) {
    this.connection = new MailboxConnection(base, () => this.sent.forget())
    this.sent = new SentLetters(base, this.connection)
    this.answers = new AnswersCheck(base, this.connection)
    this.decisions = new MailDecisions(base, this.connection)
  }

  view(productId: Id): MailboxView { return this.connection.view(productId) }
  connect(rawProduct: Id, input: ConnectInput): Promise<void> { return this.connection.connect(rawProduct, input) }
  setDrafts(rawProduct: Id, enabled: boolean): void { this.connection.setDrafts(rawProduct, enabled) }
  disconnect(rawProduct: Id): void { this.connection.disconnect(rawProduct) }
  /** Signs in and checks again, at every read and write, that this is the product's mailbox (REQ-030). */
  open<T>(ref: { productId: Id }, work: MailWork<T>): Promise<T> { return this.connection.open(ref, work) }

  findSent(ref: CampaignRef, input: ImportSearch): Promise<SentCandidate[]> { return this.sent.find(ref, input) }
  linkSent(ref: CampaignRef, choices: ImportChoice[]): { linked: number } { return this.sent.link(ref, choices) }
  ownerSent(ref: CampaignRef, input: { companyId: Id; at: string; basis: string }): void { this.sent.byOwnersWord(ref, input) }

  setWatch(ref: CampaignRef, input: WatchInput): void { this.answers.setWatch(ref, input) }
  check(ref: CampaignRef): void { this.answers.check(ref) }
  checkDue(stop: () => boolean = () => false): Promise<number> { return this.answers.checkDue(stop) }

  link(ref: CampaignRef, eventId: Id, companyId: Id | null, reason?: string): void { this.decisions.link(ref, eventId, companyId, reason) }
  label(ref: CampaignRef, eventId: Id, input: LabelInput): void { this.decisions.label(ref, eventId, input) }
  seen(ref: CampaignRef, eventId: Id): void { this.decisions.seen(ref, eventId) }
  words(ref: CampaignRef, eventId: Id): Promise<{ text: string }> { return this.decisions.words(ref, eventId) }

  /** Whether anybody at the company answered, for the checks before another letter. */
  answered(campaignId: Id, companyId: Id): boolean {
    return humanReplies(this.store.events(campaignId)).some((e) => e.companyId === companyId)
  }
  private get store(): OutreachBase['store'] { return this.base.store }
}
