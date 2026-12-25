// The answers a tool call gives the AI, and the small readings of its arguments that every part of the toolbox makes.

import type { McpToolResult } from '../mcp/protocol'
import type { PageSnapshot, SnapshotElement } from './snapshot'

export const REF = /^e\d{1,4}$/
export const HAS_PLACEHOLDER = /\{\{\s*[A-Z_]{1,20}\s*\}\}/

export const fail = (text: string): McpToolResult => ({ text, isError: true })
export const ok = (text: string): McpToolResult => ({ text })

export const str = (value: unknown): string => (typeof value === 'string' ? value : '')

export const oneLine = (text: string, max: number): string => (text.replace(/\s+/g, ' ').trim().length > max ? `${text.replace(/\s+/g, ' ').trim().slice(0, max - 1)}…` : text.replace(/\s+/g, ' ').trim())

/** "1 post", "2 posts"; `many` for a word that is not made with an s. */
export const counted = (count: number, one: string, many = `${one}s`): string => `${count} ${count === 1 ? one : many}`

export function displayAddress(url: string): string {
  try {
    const parsed = new URL(url)
    return `${parsed.host}${parsed.pathname}`
  } catch {
    return url
  }
}

export function hostAllowed(url: string, hosts: string[]): boolean {
  try {
    const host = new URL(url).hostname.toLowerCase()
    return hosts.some((domain) => host === domain || host.endsWith(`.${domain}`))
  } catch {
    return false
  }
}

export const elementIn = (snapshot: PageSnapshot | null, reference: string): SnapshotElement | undefined => snapshot?.elements.find((e) => e.ref === reference)

// Refusals that more than one tool gives.
export const BAD_REF = 'ref must be a label from browser_snapshot, like e12.'
export const NOTHING_USABLE = 'The page shows nothing usable yet. Wait a moment and look again.'
export const GONE = (reference: string): string => `${reference} is not on the page now: the page changed since it was shown. Look at the page again (browser_snapshot) and use a ref from it.`
export const NOT_SHOWN = (reference: string): string => `${reference} was not shown to you by browser_snapshot. Look at the page (browser_snapshot) and use a ref from it.`
export const CHANGED = (reference: string): string => `${reference} is not what it was when you looked (the page changed since your browser_snapshot). Look again with browser_snapshot.`
