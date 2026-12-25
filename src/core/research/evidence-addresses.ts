// The addresses research keeps: how a private one is replaced and how the different names of one thread are recognised as the same thread.

import { createHash } from 'node:crypto'
import { canonicalAddress } from './intake'

/** Stands where the address of a source was, when the address itself gave a person away. */
export const PRIVATE_LINK = '[link removed for privacy]'

/** A digest that says "this address again" without keeping the address. */
export const privateCitation = (address: string): string => `private:${createHash('sha256').update(address).digest('hex')}`

/** The platform's own name of the Reddit thread a canonical address stands in (the thread itself or a comment of it). */
export function redditThreadName(address: string): string | null {
  const thread = /^https:\/\/reddit\.com\/comments\/([a-z0-9]+)(?:\/_\/[a-z0-9]+)?$/.exec(address)
  return thread ? `t3_${thread[1]}` : null
}

/** Normalize a platform thread identity consistently for generic Feed URLs and connector fullnames. */
export function rootAddress(platform: string, externalId: string): string {
  if (platform === 'reddit' && /^t3_[a-z0-9]+$/i.test(externalId)) return `https://reddit.com/comments/${externalId.slice(3).toLowerCase()}`
  return (canonicalAddress(externalId) ?? externalId).split('/_/')[0]!
}
