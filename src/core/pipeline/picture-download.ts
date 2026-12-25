// Fetching one picture of a post from the address the page gave (the AI listed it from a snapshot of a page it visited). The address is a stranger's, so the
// application checks it before it goes anywhere: https only, no name or password in it, the usual port, a host that is a name (not a local one) or a public
// address, and every address the name resolves to is a public one. It follows at most three redirects, each checked the same way, sends no cookie and no
// header of the account, reads at most `PICTURE_MAX_BYTES` and keeps the bytes only when they are a PNG, a JPEG, a GIF or a WebP by their first bytes.
//
// The name is resolved here and again by `fetch`: a site that answers differently the second time is the one residual risk, and it can only make a
// request without credentials to an address that is not shown to anyone; what comes back is kept only when it is a picture.

import { lookup as dnsLookup } from 'node:dns/promises'
import { isIP } from 'node:net'
import { sniffMime } from './attachments'

export const PICTURE_MAX_BYTES = 8 * 1024 * 1024
export const PICTURE_TIMEOUT_MS = 20_000
const MAX_REDIRECTS = 3

export type PictureResult = { ok: true; bytes: Buffer; mime: string } | { ok: false; reason: string }

export interface DownloadDeps {
  fetch: (url: string, init: RequestInit) => Promise<Response>
  /** Every address a name resolves to. */
  lookup: (host: string) => Promise<string[]>
}

export const defaultDownloadDeps: DownloadDeps = {
  fetch: (url, init) => fetch(url, init),
  lookup: async (host) => (await dnsLookup(host, { all: true })).map((entry) => entry.address)
}

/** The IPv4 networks that are not the public internet, as their first address and the number of fixed bits. */
const CLOSED_NETWORKS: readonly (readonly [address: string, bits: number])[] = [
  ['0.0.0.0', 8],
  // Private.
  ['10.0.0.0', 8],
  ['172.16.0.0', 12],
  ['192.168.0.0', 16],
  // Shared by a carrier's customers.
  ['100.64.0.0', 10],
  // Loopback and link-local.
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  // Protocol assignments, benchmarking and documentation.
  ['192.0.0.0', 24],
  ['198.18.0.0', 15],
  ['192.0.2.0', 24],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  // Multicast and everything reserved above it.
  ['224.0.0.0', 3]
]

const ipv4Number = (address: string): number => address.split('.').reduce((value, part) => value * 256 + Number(part), 0)

function inNetwork(address: string, [first, bits]: readonly [address: string, bits: number]): boolean {
  const size = 2 ** (32 - bits)
  return Math.floor(ipv4Number(address) / size) === Math.floor(ipv4Number(first) / size)
}

function isPublicIPv6(address: string): boolean {
  const lower = address.toLowerCase()
  if (lower === '::' || lower === '::1') return false
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(lower)
  if (mapped) return isPublicAddress(mapped[1])
  // Private, link-local, multicast, documentation.
  return !(/^f[cd]/.test(lower) || /^fe[89ab]/.test(lower) || lower.startsWith('ff') || lower.startsWith('2001:db8'))
}

/** Whether an IP address is one of the public internet: not loopback, private, link-local, carrier, documentation, multicast or reserved. */
export function isPublicAddress(address: string): boolean {
  const version = isIP(address)
  if (version === 4) return !CLOSED_NETWORKS.some((network) => inNetwork(address, network))
  return version === 6 && isPublicIPv6(address)
}

const LOCAL_ADDRESS = 'That address is on this computer or its network.'
/** Endings of the names a network gives to its own computers. */
const LOCAL_ENDINGS = ['.localhost', '.local', '.internal', '.lan']

/** The host of an address; an IPv6 one without its brackets. */
const hostOf = (url: URL): string => url.hostname.replace(/^\[|\]$/g, '')

function hostProblem(host: string): string | null {
  if (host === '' || host === 'localhost' || LOCAL_ENDINGS.some((ending) => host.endsWith(ending))) return LOCAL_ADDRESS
  if (isIP(host) !== 0) return isPublicAddress(host) ? null : LOCAL_ADDRESS
  return host.includes('.') ? null : 'That is not a name on the internet.'
}

/** Why an address is not fetched, in words; null when it may be. Syntax only: the name is resolved apart. */
export function addressProblem(raw: string): string | null {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return 'The address of the picture is not an address.'
  }
  if (url.protocol !== 'https:') return 'Only https addresses are fetched.'
  if (url.username || url.password) return 'An address with a name or a password in it is not fetched.'
  if (url.port !== '' && url.port !== '443') return 'Only the usual port is used.'
  return hostProblem(hostOf(url).toLowerCase())
}

/** Reads the body up to the limit; null when it is longer. */
async function readBody(response: Response): Promise<Buffer | null> {
  const declared = Number(response.headers.get('content-length'))
  if (Number.isFinite(declared) && declared > PICTURE_MAX_BYTES) return null
  if (!response.body) return Buffer.alloc(0)
  const reader = response.body.getReader()
  const chunks: Buffer[] = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.byteLength
    if (total > PICTURE_MAX_BYTES) {
      await reader.cancel().catch(() => undefined)
      return null
    }
    chunks.push(Buffer.from(value))
  }
  return Buffer.concat(chunks)
}

const refused = (reason: string): PictureResult => ({ ok: false, reason })

/** Why the address may not be asked: by how it is written, then by where its name leads. Null when it may be. */
async function reachProblem(address: string, deps: DownloadDeps): Promise<string | null> {
  const problem = addressProblem(address)
  if (problem) return problem
  const host = hostOf(new URL(address))
  const addresses = isIP(host) !== 0 ? [host] : await deps.lookup(host)
  return addresses.length === 0 || !addresses.every(isPublicAddress) ? LOCAL_ADDRESS : null
}

/** The picture in the site's answer, or why there is none. */
async function readPicture(response: Response): Promise<PictureResult> {
  if (response.status === 401 || response.status === 403) return refused('The site does not give this picture to anyone who is not signed in.')
  if (!response.ok) return refused(`The site answered ${response.status}.`)
  const bytes = await readBody(response)
  if (bytes === null) return refused(`The picture is larger than ${PICTURE_MAX_BYTES / 1024 / 1024} MB.`)
  const mime = sniffMime(bytes.subarray(0, 16))
  if (!mime) return refused('What the site sent is not a PNG, JPEG, GIF or WebP picture.')
  return { ok: true, bytes, mime }
}

/** Asks for the picture as nobody in particular. A redirect is not followed: its address is checked first, as any other. */
const askFor = (address: string, deps: DownloadDeps): Promise<Response> =>
  deps.fetch(address, {
    redirect: 'manual',
    credentials: 'omit',
    headers: { accept: 'image/png,image/jpeg,image/gif,image/webp;q=0.9,*/*;q=0.1' },
    signal: AbortSignal.timeout(PICTURE_TIMEOUT_MS)
  })

function failureWords(error: unknown): string {
  const name = error instanceof Error ? error.name : ''
  return name === 'TimeoutError' || name === 'AbortError' ? 'The site did not answer in time.' : 'The picture could not be fetched.'
}

/** Fetches the picture at the address, or says why not. Never throws. */
export async function downloadPicture(address: string, deps: DownloadDeps = defaultDownloadDeps): Promise<PictureResult> {
  let current = address
  try {
    for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
      const problem = await reachProblem(current, deps)
      if (problem) return refused(problem)
      const response = await askFor(current, deps)
      if (response.status < 300 || response.status >= 400) return await readPicture(response)
      const next = response.headers.get('location')
      if (!next) return refused('The site sent the picture somewhere without saying where.')
      current = new URL(next, current).href
    }
    return refused('The address was passed on too many times.')
  } catch (error) {
    return refused(failureWords(error))
  }
}
