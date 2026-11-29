// The display name of a channel: an optional human-readable label chosen by the owner so raw URLs
// (such as Facebook group links) show clean names in lists, headers, Posts, Feed, Calendar, Overview and Review.
// The underlying `target` and `url` stay untouched for connectors, duplicate checks and UTM tags.

export const CHANNEL_NAME_LIMIT = 80

/** Folds internal whitespace and trims; empty text returns '' (stored as null to fall back to `channel.target`). */
export function normalizeChannelName(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim()
}

/** What the UI shows for a channel: the owner's custom name when set, otherwise its normalized target/address. */
export function channelDisplayName(channel: { name?: string | null; target: string }): string {
  const custom = channel.name ? normalizeChannelName(channel.name) : ''
  return custom || channel.target
}

/**
 * Why a rename draft cannot be saved, or null when it can.
 * Clearing a custom name back to empty (or typing the original address) is allowed when a custom name is currently set.
 */
export function channelRenameProblem(currentName: string | null | undefined, target: string, draft: string): 'unchanged' | 'too_long' | null {
  const normalized = normalizeChannelName(draft)
  if (normalized.length > CHANNEL_NAME_LIMIT) return 'too_long'
  const effectiveCurrent = currentName ? normalizeChannelName(currentName) : ''
  const next = normalized === '' || normalized === target ? '' : normalized
  if (next === effectiveCurrent) return 'unchanged'
  return null
}
