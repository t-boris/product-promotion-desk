// Vercel Blob client speaking directly to the documented Vercel Blob REST API via HttpPort (DEC-081).
// Zero external dependencies: streams files from disk via HttpPort (`PUT https://vercel.com/api/blob/?pathname=...`)
// and deletes them right after a platform fetches the temporary media (`POST https://vercel.com/api/blob/delete`).
// Security: the BLOB_READ_WRITE_TOKEN stays only in the encrypted keychain vault and is NEVER logged or persisted in SQLite.

import { jsonOrUndefined } from '../../shared/problems'
import type { HttpFile, HttpPort } from '../ports'

export const VERCEL_BLOB_API_BASE = 'https://vercel.com/api/blob'
export const VERCEL_BLOB_API_VERSION = '13'

const TOKEN_PATTERN = /^vercel_blob_rw_([A-Za-z0-9-]+)_([A-Za-z0-9_-]{8,})$/

/** Parses a Vercel Blob read-write token (`vercel_blob_rw_<storeId>_<secret>`) and returns its non-secret store id, or null if invalid. */
export function parseVercelBlobToken(raw: string): { storeId: string } | null {
  const trimmed = raw.trim()
  const match = TOKEN_PATTERN.exec(trimmed)
  if (!match?.[1]) return null
  return { storeId: match[1] }
}

/** Plain-language problem with a Vercel Blob token, or null when it looks valid. */
export function vercelBlobTokenProblem(raw: string): string | null {
  const trimmed = raw.trim()
  if (trimmed === '') return 'Paste your BLOB_READ_WRITE_TOKEN from Vercel Storage (starts with vercel_blob_rw_).'
  if (/\s/.test(trimmed) || trimmed.length > 512) {
    return 'This does not look like a Vercel Blob token: it is one word without spaces. Copy the BLOB_READ_WRITE_TOKEN value only (without the variable name or quotes).'
  }
  if (!parseVercelBlobToken(trimmed)) {
    return 'This does not look like a Vercel Blob read-write token: it should start with vercel_blob_rw_<store-id>_....'
  }
  return null
}

/** Refusals whose code alone says what is wrong. */
const REFUSALS_BY_CODE = new Map([
  ['store_suspended', 'This Vercel Blob store is suspended (likely due to Hobby monthly quota). Check Vercel Storage → Usage.'],
  ['store_not_found', 'This Vercel Blob store was not found. Check that the store still exists in Vercel Storage.']
])

/** The code and the message of a refusal, each empty when Vercel gave none: the answer may also be plain text or empty. */
function vercelErrorOf(text: string): { code: string; message: string } {
  const said = (jsonOrUndefined(text) as { error?: { code?: unknown; message?: unknown } } | null | undefined)?.error
  return { code: typeof said?.code === 'string' ? said.code : '', message: typeof said?.message === 'string' ? said.message : '' }
}

/** A refusal no advice is known for, in Vercel's own words. */
function plainRefusal(status: number, code: string, message: string): string {
  if (!code && !message) return `HTTP ${status}`
  return `${code || 'error'}${message ? `: ${message}` : ''} (HTTP ${status})`
}

function vercelRefusalOf(status: number, text: string): string {
  const { code, message } = vercelErrorOf(text)
  const said = message || code
  const combined = `${code} ${message}`
  if (/private/i.test(combined) && /public/i.test(combined)) {
    return `This Vercel Blob store is private (${said}). Create a Public Blob store in Vercel Storage so Instagram and Threads can fetch temporary post media.`
  }
  if (code === 'forbidden' || status === 401 || status === 403) {
    return `Vercel rejected the token (${said || `HTTP ${status}`}). Check that BLOB_READ_WRITE_TOKEN is active and copied completely.`
  }
  return REFUSALS_BY_CODE.get(code) ?? plainRefusal(status, code, message)
}

export interface VercelBlobPutOptions {
  /** Adds a random suffix to prevent URL guessing/collisions (default: true for temporary media; false for stable pages). */
  randomSuffix?: boolean
  /** Allows replacing an existing blob at the exact same pathname (default: false; true for stable pages). */
  allowOverwrite?: boolean
  /** Cache-Control max-age in seconds (default: 3600). */
  cacheControlMaxAge?: number
}

export class VercelBlobStore {
  readonly storeId: string

  constructor(
    private readonly http: HttpPort,
    private readonly token: string,
    private readonly apiBase: string = VERCEL_BLOB_API_BASE
  ) {
    const parsed = parseVercelBlobToken(token)
    if (!parsed) throw new Error('Invalid Vercel Blob read-write token.')
    this.storeId = parsed.storeId
  }

  private commonHeaders(): Record<string, string> {
    return {
      authorization: `Bearer ${this.token}`,
      'x-api-version': VERCEL_BLOB_API_VERSION,
      'x-vercel-blob-store-id': this.storeId
    }
  }

  /** Uploads a file as a public blob and returns its HTTPS URL. */
  async put(key: string, file: HttpFile, options: VercelBlobPutOptions = {}): Promise<{ url: string }> {
    const query = new URLSearchParams({ pathname: key }).toString()
    const headers: Record<string, string> = {
      ...this.commonHeaders(),
      'x-vercel-blob-access': 'public',
      'x-content-type': file.mime,
      'x-add-random-suffix': options.randomSuffix === false ? '0' : '1',
      'x-cache-control-max-age': String(options.cacheControlMaxAge ?? 3600)
    }
    if (options.allowOverwrite) headers['x-allow-overwrite'] = '1'
    const answer = await this.http.request({
      method: 'PUT',
      url: `${this.apiBase}/?${query}`,
      headers,
      file
    })
    if (answer.status < 200 || answer.status >= 300) {
      throw new Error(`Vercel Blob did not accept the file: ${vercelRefusalOf(answer.status, answer.text)}`)
    }
    const given = (jsonOrUndefined(answer.text) as { url?: unknown } | null | undefined)?.url
    const url = typeof given === 'string' ? given.trim() : ''
    if (!/^https:\/\//i.test(url)) {
      throw new Error('Vercel Blob accepted the file but did not return a public HTTPS address.')
    }
    return { url }
  }

  /** Deletes a previously uploaded blob by its URL. A blob that is already gone is treated as deleted. */
  async remove(url: string): Promise<void> {
    const answer = await this.http.request({
      method: 'POST',
      url: `${this.apiBase}/delete`,
      headers: this.commonHeaders(),
      json: { urls: [url] }
    })
    if ((answer.status < 200 || answer.status >= 300) && answer.status !== 404) {
      throw new Error(`Vercel Blob did not delete the file: ${vercelRefusalOf(answer.status, answer.text)}`)
    }
  }
}
