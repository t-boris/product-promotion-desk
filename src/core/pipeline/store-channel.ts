// What the flow writes on the channel's own row: its status and the times of its checks, the baseline of the account's inbox and what the platform lets it do.

import type { Capability, CapabilityKey, CapabilityStatus, ChannelStatus, Id } from '../../shared/types'
import { toJson } from '../db/database'
import { RecordStore, changedColumns } from './store-records'

export interface ChannelPatch {
  status?: ChannelStatus
  statusDetail?: string
  lastRunAt?: string
  lastSuccessAt?: string
  nextCheckAt?: string | null
  baselineDoneAt?: string
  /** When the one-time look-back was made (DEC-040). */
  lookedBackAt?: string
  reads?: boolean
}

export class ChannelStore extends RecordStore {
  updateChannel(id: Id, patch: ChannelPatch): void {
    const { sets, values } = changedColumns([
      ['status', patch.status],
      ['status_detail', patch.statusDetail],
      ['last_run_at', patch.lastRunAt],
      ['last_success_at', patch.lastSuccessAt],
      ['next_check_at', patch.nextCheckAt],
      ['baseline_done_at', patch.baselineDoneAt],
      ['looked_back_at', patch.lookedBackAt],
      ['reads', patch.reads === undefined ? undefined : Number(patch.reads)]
    ])
    if (sets.length === 0) return
    this.db.prepare(`UPDATE channels SET ${sets.join(', ')} WHERE id = ?`).run(...values, id)
    this.core.events.changed('channels')
  }

  // ───────────── the account inbox (DEC-039) ─────────────

  /** Whether the account's inbox was read for this channel before: the first read is the baseline and queues nothing. */
  inboxBaselineDone(channelId: Id): boolean {
    const row = this.db.prepare('SELECT inbox_baseline_done_at AS at FROM channels WHERE id = ?').get(channelId) as { at: string | null } | undefined
    return row?.at != null
  }

  markInboxBaselineDone(channelId: Id): void {
    this.db.prepare('UPDATE channels SET inbox_baseline_done_at = ? WHERE id = ? AND inbox_baseline_done_at IS NULL').run(this.now(), channelId)
  }

  /**
   * Records what the last read of the inbox found out about it in the capability row of the channel, so the Status tab says why replies and mentions are
   * (not) collected. Written only when the answer changed, so a quiet channel does not stir the screen on every check.
   */
  noteCapability(channelId: Id, key: CapabilityKey, status: CapabilityStatus, detail: string): void {
    const row = this.db.prepare('SELECT capabilities_json AS json FROM channels WHERE id = ?').get(channelId) as { json: string } | undefined
    if (!row) return
    let current: Capability[] = []
    try {
      const parsed: unknown = JSON.parse(row.json)
      if (Array.isArray(parsed)) current = parsed as Capability[]
    } catch {
      current = []
    }
    const had = current.find((c) => c.key === key)
    if (had && had.status === status && had.detail === detail) return
    const next: Capability = { key, status, detail, checkedAt: this.now() }
    const rows = had ? current.map((c) => (c.key === key ? next : c)) : [...current, next]
    this.db.prepare('UPDATE channels SET capabilities_json = ? WHERE id = ?').run(toJson(rows), channelId)
    this.core.events.changed('channels')
  }
}
