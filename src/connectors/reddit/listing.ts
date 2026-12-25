// What every reading of Reddit's JSON starts from: the children of a listing, the name of a thing, its address, and how deleted things look.

import { asRecord, str } from '../text'

export const REDDIT_ORIGIN = 'https://www.reddit.com'

export const DELETED_NAMES = new Set(['[deleted]', '[removed]'])
export const DELETED_BODIES = new Set(['[deleted]', '[removed]'])

export function absoluteUrl(permalink: string): string {
  if (/^https?:\/\//i.test(permalink)) return permalink
  return `${REDDIT_ORIGIN}${permalink.startsWith('/') ? '' : '/'}${permalink}`
}

/** The children of anything that holds some, whatever it says it is; none when there are none. */
export function childrenOf(listing: unknown): unknown[] {
  const data = asRecord(asRecord(listing)?.data)
  return Array.isArray(data?.children) ? data.children : []
}

/** The children of a real listing; null when the answer is not one. */
export function commentChildren(listing: unknown): unknown[] | null {
  const root = asRecord(listing)
  if (root?.kind !== 'Listing') return null
  const data = asRecord(root.data)
  return Array.isArray(data?.children) ? data.children : null
}

/** The fullname of a thing, made from its id when Reddit left the name out; '' when it has neither. */
export function fullnameOf(data: Record<string, unknown>, prefix: 't1' | 't3'): string {
  return str(data.name) || (str(data.id) ? `${prefix}_${str(data.id)}` : '')
}
