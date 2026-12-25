// The permanent Privacy Policy and Data Deletion pages the owner publishes to a Vercel Blob store: what is asked for them is checked here, and
// the two pages are put and read back the way a platform's crawler reads them.

import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ApiError, type ApiArgs } from '../../shared/api'
import { buildDataDeletionText, buildPrivacyPolicyText } from '../../shared/legal-pages'
import type { PublishedLegalPages } from '../../shared/types'
import type { VercelBlobStore } from '../net/vercel-blob'
import type { HttpPort } from '../ports'

/** Stable pathnames inside Vercel Blob for Privacy Policy & Data Deletion pages. */
export const LEGAL_PRIVACY_PATH = 'legal/privacy-policy.txt'
export const LEGAL_DELETION_PATH = 'legal/data-deletion.txt'

const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '')

/** Who publishes the pages; `websiteUrl` is empty when none was given. */
export type LegalPageDetails = Pick<PublishedLegalPages, 'appName' | 'contactEmail'> & { websiteUrl: string }

export interface LegalPageTexts {
  privacy: string
  deletion: string
}

/** The website as a full address; one typed without a scheme is taken as https. Empty stays empty. */
function websiteAddress(given: string): string {
  if (given === '') return ''
  const address = /^https?:\/\//i.test(given) ? given : `https://${given}`
  try {
    const parsed = new URL(address)
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') throw new Error('scheme')
    if (parsed.username || parsed.password) throw new Error('creds')
    return parsed.toString()
  } catch {
    throw new ApiError('invalid_input', 'The website URL must be a valid https:// address (or leave it empty).')
  }
}

/** What the owner typed, cleaned; what cannot stand on a public page is refused in words. */
export function legalPageDetails(args: ApiArgs<'filePlace.publishLegal'>): LegalPageDetails {
  const appName = text(args.appName).replace(/\s+/g, ' ')
  if (appName.length < 2 || appName.length > 100) {
    throw new ApiError('invalid_input', 'Enter an app or publisher name (2 to 100 characters).')
  }
  const contactEmail = text(args.contactEmail).toLowerCase()
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail) || contactEmail.length > 254) {
    throw new ApiError('invalid_input', 'Enter a valid contact e-mail address for privacy and data-deletion inquiries.')
  }
  return { appName, contactEmail, websiteUrl: websiteAddress(text(args.websiteUrl)) }
}

export function legalPageTexts(details: LegalPageDetails, now: Date): LegalPageTexts {
  const { appName, contactEmail, websiteUrl } = details
  const input = { appName, contactEmail, ...(websiteUrl ? { websiteUrl } : {}), updatedDate: now.toISOString().slice(0, 10) }
  return { privacy: buildPrivacyPolicyText(input), deletion: buildDataDeletionText(input) }
}

/** Verifies a published page is publicly readable with HTTP 200 OK (as Meta's crawler expects). */
async function requireReadable(http: HttpPort, label: string, url: string, expected: string): Promise<void> {
  const res = await http.request({ method: 'GET', url })
  if (res.status !== 200 || !res.text.includes(expected.slice(0, 40))) {
    throw new ApiError('invalid_state', `The ${label} page was uploaded, but its public URL returned HTTP ${res.status}. Make sure your Vercel Blob store is set to Public.`)
  }
}

/** Puts both pages at their stable addresses, by way of files in `dir`, and gives the addresses once both can be read by anyone. */
export async function putLegalPages(
  http: HttpPort,
  store: VercelBlobStore,
  texts: LegalPageTexts,
  dir: string
): Promise<Pick<PublishedLegalPages, 'privacyPolicyUrl' | 'dataDeletionUrl'>> {
  const privacyFile = join(dir, 'privacy-policy.txt')
  const deletionFile = join(dir, 'data-deletion.txt')
  writeFileSync(privacyFile, texts.privacy, 'utf8')
  writeFileSync(deletionFile, texts.deletion, 'utf8')

  const opts = { randomSuffix: false, allowOverwrite: true, cacheControlMaxAge: 3600 }
  const mime = 'text/plain; charset=utf-8'
  const privacy = await store.put(LEGAL_PRIVACY_PATH, { path: privacyFile, name: 'privacy-policy.txt', mime }, opts)
  const deletion = await store.put(LEGAL_DELETION_PATH, { path: deletionFile, name: 'data-deletion.txt', mime }, opts)

  await requireReadable(http, 'Privacy Policy', privacy.url, texts.privacy)
  await requireReadable(http, 'Data Deletion', deletion.url, texts.deletion)
  return { privacyPolicyUrl: privacy.url, dataDeletionUrl: deletion.url }
}
