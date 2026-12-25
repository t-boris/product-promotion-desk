// What becomes of a post the triage has read (triage.ts): a finding with its label, or, for a `reply`, the ordinary opportunity.

import type { Finding } from '../../shared/types'
import { oneLine } from '../assist/kit'
import { MAX_LOOK_BACK_DAYS } from '../channels/settings'
import type { Core } from '../core'
import type { RemoteDiscussion } from '../ports'
import type { FindingStore } from './findings'
import type { Ingestor } from './ingest'
import { DAY_MS, guardedThread, type Tally, type TriagePass } from './triage-pass'
import type { ReadVerdict } from './triage-prompt'
import { errorMessage } from './util'

/** A post older than this when it is read can no longer be a `reply`: a thread that old is not worth joining (the look-back never goes further either). */
export const OLD_POST_PREFIX = 'Older than a month: '

/** The reason of a post that was labelled `reply` and then could not be queued: it is only worth noticing, and says why. */
export function blockedRelation(reason: string, relation: string): string {
  return oneLine(`Not queued (${reason}). ${relation}`, 200)
}

export class VerdictKeeper {
  constructor(
    private readonly core: Core,
    private readonly findings: FindingStore,
    private readonly ingestor: Ingestor
  ) {}

  /** Writes the verdict on a read post. A `reply` opens the ordinary opportunity; when it cannot be opened the post is only worth noticing, and says why. */
  settle(pass: TriagePass, finding: Finding, thread: RemoteDiscussion, answer: ReadVerdict): void {
    if (guardedThread(this.core, pass.channel, finding.externalId)) return
    const verdict = this.agedOut(finding, thread, answer)
    try {
      this.core.db.transaction(() => {
        if (verdict.label === 'reply') this.queueReply(pass, finding, thread, verdict.relation)
        else this.keep(pass.tally, finding, verdict.label, verdict.relation)
      })()
    } catch (error) {
      // Nothing of this post was kept (the transaction is rolled back): it is read again at the next pass.
      this.core.log.error('triage', `The verdict on a post could not be stored: ${oneLine(errorMessage(error), 200)}`, pass.channel.id)
    }
  }

  /** A post that has aged past the look-back while it waited can no longer become a reply: it is only worth noticing, and says so. */
  private agedOut(finding: Finding, thread: RemoteDiscussion, answer: ReadVerdict): ReadVerdict {
    const written = Date.parse(thread.postedAt ?? finding.postedAt ?? '')
    const tooOld = Number.isFinite(written) && written < this.core.clock.now().getTime() - MAX_LOOK_BACK_DAYS * DAY_MS
    return answer.label === 'reply' && tooOld ? { label: 'notice', relation: oneLine(`${OLD_POST_PREFIX}${answer.relation}`, 200) } : answer
  }

  private queueReply({ channel, account, tally }: TriagePass, finding: Finding, thread: RemoteDiscussion, relation: string): void {
    const result = this.ingestor.ingestTriagedPost(channel, account, thread, relation)
    if (!result.opportunity) {
      this.keep(tally, finding, 'notice', blockedRelation(result.blocked ?? 'it could not be queued', relation))
      return
    }
    if (!this.findings.settleRead(finding.id, { label: 'reply', relation, opportunityId: result.opportunity.id })) return
    tally.touched.add(finding.id)
    tally.replies++
    if (result.opened) tally.newOpportunities++
  }

  /** Settles a read post as a finding and nothing more. */
  private keep(tally: Tally, finding: Finding, label: 'notice' | 'skip', relation: string): void {
    if (!this.findings.settleRead(finding.id, { label, relation, opportunityId: null })) return
    tally.touched.add(finding.id)
    if (label === 'notice') tally.noticed++
  }
}
