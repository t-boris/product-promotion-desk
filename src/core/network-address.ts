// Whether an address of a page leads to this computer or its network instead of the internet. The visit to a website (REQ-012) never goes to one unless
// it is the very address the owner gave.

import { isIP } from 'node:net'
import { isPublicAddress } from './pipeline/picture-download'

/** By the name alone: a public name that resolves to a private address is not told apart here. An address that cannot be read counts as private. */
export function isPrivateUrl(raw: string): boolean {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return true
  }
  const host = url.hostname.replace(/^\[|\]$/g, '').replace(/\.$/, '').toLowerCase()
  if (isIP(host) !== 0) return !isPublicAddress(host)
  return host === '' || !host.includes('.') || /\.(?:localhost|local|internal|lan|home|intranet|corp|home\.arpa)$/.test(host)
}
