// What a publish request of Instagram looked like, in one line for the log: its path, the name of its operation and the length of its caption, never the
// caption itself or any token or cookie. It tells an empty caption the page sent from a caption the site dropped.

import type { Session } from 'electron'
import { jsonOrUndefined, noteProblem } from '../shared/problems'

type UploadData = { bytes?: Buffer }[]

interface PublishRequest {
  url: string
  method: string
  uploadData?: UploadData
}

const PUBLISH_URLS = ['https://*.instagram.com/api/v1/media/configure/*', 'https://*.instagram.com/api/v1/web/create/*', 'https://*.instagram.com/api/graphql*', 'https://*.instagram.com/graphql*']

const MAX_BODY = 65_536
const MAX_DEPTH = 8

/** Where on Instagram a request goes, when it is an address posts are published through. Null for every other one. */
function publishAddress(url: string): { host: string; path: string; isGraphql: boolean } | null {
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return null
  }
  const host = parsed.hostname.toLowerCase()
  if (host !== 'instagram.com' && !host.endsWith('.instagram.com')) return null
  const path = parsed.pathname
  const isConfigure = /\/api\/v1\/(?:media\/configure|web\/create)\b/i.test(path)
  const isGraphql = /^\/(?:api\/)?graphql\b/i.test(path)
  return isConfigure || isGraphql ? { host, path, isGraphql } : null
}

/** The length of the first caption in a JSON value, however deep it is; null when there is none. */
function captionLengthIn(value: unknown, depth = 0): number | null {
  if (depth > MAX_DEPTH || value === null || typeof value !== 'object') return null
  if (!Array.isArray(value)) {
    const record = value as Record<string, unknown>
    for (const key of ['caption', 'caption_text']) {
      const caption = record[key]
      if (typeof caption === 'string') return caption.length
    }
  }
  for (const inner of Object.values(value)) {
    const length = captionLengthIn(inner, depth + 1)
    if (length !== null) return length
  }
  return null
}

function bodyOf(uploadData: UploadData | undefined): string {
  return (uploadData ?? [])
    .map((part) => (part.bytes ? part.bytes.toString('utf8') : ''))
    .join('')
    .slice(0, MAX_BODY)
    .trim()
}

/** What the body says: JSON, or a form whose `variables` are JSON and which names its operation. */
function readBody(body: string): { friendly: string | null; captionLen: number | null } {
  if (body.startsWith('{') || body.startsWith('[')) {
    const captionLen = captionLengthIn(jsonOrUndefined(body))
    if (captionLen !== null) return { friendly: null, captionLen }
  }
  if (body.length === 0) return { friendly: null, captionLen: null }
  const params = new URLSearchParams(body)
  const direct = params.get('caption') ?? params.get('caption_text')
  return {
    friendly: params.get('fb_api_req_friendly_name'),
    captionLen: direct !== null ? direct.length : captionLengthIn(jsonOrUndefined(params.get('variables') ?? ''))
  }
}

/** Whether the name of an operation speaks of publishing: most of what goes through GraphQL does not. */
const namesPublishing = (friendly: string | null): boolean => friendly !== null && /(?:create|publish|configure|share|upload|media)/i.test(friendly)

/**
 * Extracts purely structural Instagram publish metadata (path, optional GraphQL friendly name, and numeric caption
 * character length — NEVER the caption text or any token/cookie) from a POST body so we can distinguish client-side
 * empty captions from server-side caption stripping.
 */
export function describeInstagramPublishRequest(url: string, method: string, uploadData?: UploadData): string | null {
  if (method.toUpperCase() !== 'POST') return null
  const address = publishAddress(url)
  if (!address) return null
  const { friendly, captionLen } = readBody(bodyOf(uploadData))
  if (address.isGraphql && captionLen === null && !namesPublishing(friendly)) return null
  const safeFriendly = friendly ? ` friendly=${friendly.replace(/[^A-Za-z0-9_.-]/g, '').slice(0, 60)}` : ''
  return `POST ${address.host}${address.path}${safeFriendly} captionLen=${captionLen === null ? 'missing' : captionLen}`
}

/** Read-only structural diagnostics for Instagram publish POSTs (only numeric captionLen, never user text). Every request goes on unchanged. */
export function watchInstagramPublishes(ses: Session, onNote: (note: string) => void): void {
  if (typeof ses.webRequest.onBeforeRequest !== 'function') return
  ses.webRequest.onBeforeRequest({ urls: PUBLISH_URLS }, (details: PublishRequest, callback: (resp: Record<string, unknown>) => void) => {
    try {
      const note = describeInstagramPublishRequest(details.url, details.method, details.uploadData)
      if (note) onNote(note)
    } catch (error) {
      // Never block or interfere with network requests.
      noteProblem('browser', 'A publish request of Instagram could not be described', error)
    }
    callback({})
  })
}
