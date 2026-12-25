// What is kept of the readings of each channel's audience: when each list was read and tried, how many people were seen, and what stopped it.
import type { Id } from '../../shared/types'
import type { Core } from '../core'

export interface AudienceRow {
  followers_read_at: string | null
  followers_tried_at: string | null
  followers_seen: number
  followers_complete: number
  likes_read_at: string | null
  likes_tried_at: string | null
  problem: string
}

const EMPTY: AudienceRow = { followers_read_at: null, followers_tried_at: null, followers_seen: 0, followers_complete: 0, likes_read_at: null, likes_tried_at: null, problem: '' }

export class AudienceRows {
  constructor(private readonly core: Core) {}

  of(channelId: Id): AudienceRow {
    return (this.core.db.prepare('SELECT * FROM audience_reads WHERE channel_id = ?').get(channelId) as AudienceRow | undefined) ?? EMPTY
  }

  save(channelId: Id, patch: Partial<AudienceRow>): void {
    const next = { ...this.of(channelId), ...patch }
    this.core.db
      .prepare(
        `INSERT INTO audience_reads (channel_id, followers_read_at, followers_tried_at, followers_seen, followers_complete, likes_read_at, likes_tried_at, problem)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (channel_id) DO UPDATE SET followers_read_at = excluded.followers_read_at, followers_tried_at = excluded.followers_tried_at,
           followers_seen = excluded.followers_seen, followers_complete = excluded.followers_complete, likes_read_at = excluded.likes_read_at,
           likes_tried_at = excluded.likes_tried_at, problem = excluded.problem`
      )
      .run(channelId, next.followers_read_at, next.followers_tried_at, next.followers_seen, next.followers_complete, next.likes_read_at, next.likes_tried_at, next.problem)
    this.core.events.changed('people')
  }
}
