// The numbers Threads gives, read with care: a metric or an allowance it leaves out is unknown, never a guess of zero.
import type { PublishingQuota } from '../../shared/api'
import type { PostNumbers } from '../../shared/post-numbers'
import type { ThreadsInsights, ThreadsPublishingLimit } from './api'

type Allowance = NonNullable<ThreadsPublishingLimit['data']>[number]

/** The allowance of 24 hours that is counted with when Threads leaves it out of its answer. */
const POSTS_A_DAY = 250
const REPLIES_A_DAY = 1000
const DAY_SECONDS = 86_400

const wholeNumber = (value: unknown): number | null => (typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : null)

const metric = (insights: ThreadsInsights, name: string) => (insights.data ?? []).find((entry) => entry.name === name)

export const followersIn = (insights: ThreadsInsights): number | null => wholeNumber(metric(insights, 'followers_count')?.total_value?.value)

export function postNumbersIn(insights: ThreadsInsights): PostNumbers {
  const of = (name: string): number | null => wholeNumber(metric(insights, name)?.values?.[0]?.value)
  return { likes: of('likes'), comments: of('replies'), views: of('views') }
}

const positiveOr = (value: number | undefined, usual: number): number => (typeof value === 'number' && value > 0 ? value : usual)

/** The allowance of posts, of which `used` are spent, with the separate one of replies when Threads tells it. */
export function quotaIn(entry: Allowance, used: number, readAt: string): PublishingQuota {
  const quota: PublishingQuota = {
    used: Math.max(0, used),
    limit: positiveOr(entry.config?.quota_total, POSTS_A_DAY),
    windowHours: Math.max(1, Math.round(positiveOr(entry.config?.quota_duration, DAY_SECONDS) / 3600)),
    readAt
  }
  if (typeof entry.reply_quota_usage !== 'number') return quota
  return { ...quota, replies: { used: Math.max(0, entry.reply_quota_usage), limit: positiveOr(entry.reply_config?.quota_total, REPLIES_A_DAY) } }
}
