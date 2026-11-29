// Vercel Blob client speaking directly to the documented Vercel Blob REST API via HttpPort (DEC-081).
// Zero external dependencies: streams files from disk via HttpPort (`PUT https://vercel.com/api/blob/?pathname=...`)
// and deletes them right after a platform fetches the temporary media (`POST https://vercel.com/api/blob/delete`).
// Security: the BLOB_READ_WRITE_TOKEN stays only in the encrypted keychain vault and is NEVER logged or persisted in SQLite.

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

function vercelRefusalOf(status: number, text: string): string {
  let code = ''
  let message = ''
  try {
    const parsed = JSON.parse(text) as { error?: { code?: unknown; message?: unknown } }
    if (typeof parsed?.error?.code === 'string') code = parsed.error.code
    if (typeof parsed?.error?.message === 'string') message = parsed.error.message
  } catch {
    // plain text or empty response
  }
  const combined = `${code} ${message}`
  if (/private/i.test(combined) && /public/i.test(combined)) {
    return `This Vercel Blob store is private (${message || code}). Create a Public Blob store in Vercel Storage so Instagram and Threads can fetch temporary post media.`
  }
  if (code === 'forbidden' || status === 401 || status === 403) {
    return `Vercel rejected the token (${message || code || `HTTP ${status}`}). Check that BLOB_READ_WRITE_TOKEN is active and copied completely.`
  }
  if (code === 'store_suspended') {
    return 'This Vercel Blob store is suspended (likely due to Hobby monthly quota). Check Vercel Storage → Usage.'
  }
  if (code === 'store_not_found') {
    return 'This Vercel Blob store was not found. Check that the store still exists in Vercel Storage.'
  }
  if (code || message) {
    return `${code || 'error'}${message ? `: ${message}` : ''} (HTTP ${status})`
  }
  return `HTTP ${status}`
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
    let url = ''
    try {
      const parsed = JSON.parse(answer.text) as { url?: unknown }
      if (typeof parsed?.url === 'string') url = parsed.url.trim()
    } catch {
      // handled below
    }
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
