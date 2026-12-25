// The authority of a post mission (B1): what stands between the AI's page and the press of the control that publishes. It is built from a gate grant
// by the send flow (mission-publisher.ts) and nowhere else, and it is the only holder of a send ticket.

import { renderForPlatform } from '../../shared/post-format'
import type { ApprovedContent, LeaseResult, PostAuthority, SubmitLease } from '../browser-agent/post-submit'
import type { Core } from '../core'
import type { PublishRequest } from '../ports'
import type { GateGrant, SendGate } from './gate'
import { contentHash } from './hash'
import { errorMessage } from './util'

/** What the authority says when the owner used a sign-in or sign-out page of the session after the sign-in was checked. */
const SESSION_DOUBT = 'A sign-in or sign-out page was used in the account\'s browser after the sign-in was checked, so it is not known who is signed in.'

/** Whether the owner did something in the account's session since the sign-in was checked (a number that moved: `BrowserSession.identityEpoch`). */
export interface SessionWatch {
  moved(): boolean
}

/** The content a mission was given is not the approved draft as its platform shows it: a programming error, refused before any step. */
export class MissionContentError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'MissionContentError'
  }
}

/** Whether what the mission will type is exactly what the application renders from the approved draft for this platform. */
function isApprovedContent({ draft, channel }: GateGrant, content: ApprovedContent, attachments: PublishRequest['attachments']): boolean {
  const shown = renderForPlatform(draft, channel.platform)
  const same = shown.title === content.title && shown.text === content.text && shown.link === content.link && JSON.stringify(shown.attachments) === JSON.stringify(attachments)
  // The flair and the topic are not rendered into the text: they are compared with the draft's own.
  return same && (content.flair ?? null) === (draft.flair ?? null) && (content.topicTag ?? null) === (draft.topicTag ?? null)
}

/**
 * The authority one mission is given. It is built for one grant and one attempt, from the content the mission will type, and it is the
 * only holder of a ticket: the toolbox sees a lease on one for the length of one submit step.
 */
export class MissionAuthority implements PostAuthority {
  committed = false
  sealed = false
  readonly content: ApprovedContent
  private readonly typedHash: string

  /**
   * `content`, with the files of `send`, is what the mission will put into the form. Two things bind it. The ticket the gate gives is bound to the hash of the APPROVED
   * DRAFT (what the owner saw and approved: a post written in the post editor is hashed as its Markdown source, with its markup), so the
   * ticket is checked against that hash, computed here with the same function the gate and the approval use. And what the mission types must
   * be exactly what the application renders from that draft for this platform (the preview, the check and the send use the same function),
   * so a mission that was handed anything else is refused here, before it can press anything.
   */
  constructor(
    private readonly core: Core,
    private readonly gate: Pick<SendGate, 'renewTicket'>,
    private readonly grant: GateGrant,
    content: ApprovedContent,
    private readonly send: { attachments: PublishRequest['attachments']; automatic: boolean; watch: SessionWatch }
  ) {
    if (!isApprovedContent(grant, content, send.attachments)) throw new MissionContentError('What the mission would type is not what was approved for this platform. Nothing was submitted.')
    // A copy nobody can change afterwards: what the mission types is what was checked above, and the ticket must be bound to the approved draft.
    this.content = Object.freeze({ ...content })
    this.typedHash = contentHash(grant.draft, grant.account, content.destination, grant.channel.platform)
  }

  seal(): void {
    this.sealed = true
  }

  /** The owner used a sign-in or sign-out page of the session since the sign-in was checked. Once seen, it stays seen: the check does not become current again. */
  get sessionMoved(): boolean {
    if (!this.moved && this.send.watch.moved()) this.moved = true
    return this.moved
  }

  private moved = false

  async lease<T>(use: (lease: SubmitLease) => Promise<T>): Promise<LeaseResult<T>> {
    if (this.sealed) return { ok: false, reason: 'The mission is over; nothing is submitted any more.' }
    if (this.committed) return { ok: false, reason: 'The control was already pressed; nothing more is submitted in this mission.' }
    if (this.sessionMoved) return { ok: false, reason: SESSION_DOUBT }
    // A fresh ticket for the attempt that is running, after the gate has looked at everything that can change meanwhile.
    const renewal = this.gate.renewTicket(this.grant, this.send.automatic)
    if (!renewal.allowed) return { ok: false, reason: renewal.reasons.join(' ') }
    const ticket = renewal.ticket
    try {
      // The ticket must be for exactly this content, account and destination. One for anything else is thrown away unused.
      this.core.tickets.assertValid(ticket, { accountId: this.grant.account.id, destination: this.content.destination, contentHash: this.typedHash })
    } catch (error) {
      this.core.tickets.revoke(ticket)
      return { ok: false, reason: `The send ticket is not for this content: ${errorMessage(error)}` }
    }
    const lease: SubmitLease = {
      ticket,
      commit: () => {
        // The last word before a press: a mission that was ended meanwhile (Stop, the engine, the time) presses nothing, however far this step got.
        if (this.sealed) throw new Error('The mission is over; nothing is pressed.')
        if (this.committed) throw new Error('The control was already pressed.')
        if (this.sessionMoved) throw new Error(SESSION_DOUBT)
        this.committed = true
      },
      release: () => {
        this.committed = false
      }
    }
    try {
      return { ok: true, value: await use(lease) }
    } finally {
      // Single use: whatever happened, this ticket opens nothing from here on.
      this.core.tickets.revoke(ticket)
    }
  }
}
