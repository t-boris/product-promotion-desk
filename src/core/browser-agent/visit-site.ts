// The site of a visit for a video (REQ-012): which addresses belong to it, and how an address may be shown and kept.

import { isPrivateUrl } from '../network-address'

export interface VisitSite {
  /** The host the visit stays on, with everything under it. */
  host: string
  /** For an address on this computer or its network: exactly this host and port. Null for a site on the internet. */
  exact: string | null
}

/** The site of the owner's address; "www." is not a part of it, so the visit may go to its other sub-domains. */
export function visitSite(address: string): VisitSite {
  const url = new URL(/^https?:\/\//i.test(address.trim()) ? address.trim() : `https://${address.trim()}`)
  if (isPrivateUrl(url.href)) return { host: url.hostname, exact: url.host }
  return { host: url.hostname.toLowerCase().replace(/^www\./, '').replace(/\.$/, ''), exact: null }
}

export function onSite(address: string, site: VisitSite): boolean {
  let url: URL
  try {
    url = new URL(address)
  } catch {
    return false
  }
  if ((url.protocol !== 'https:' && url.protocol !== 'http:') || url.username !== '' || url.password !== '') return false
  if (site.exact !== null) return url.host === site.exact
  const host = url.hostname.toLowerCase().replace(/\.$/, '')
  return (host === site.host || host.endsWith(`.${site.host}`)) && !isPrivateUrl(url.href)
}

/** An address as it may be shown and kept: without its query and its fragment, which can hold a name, an e-mail address or a key. */
export function plainAddress(address: string): string {
  try {
    const url = new URL(address)
    return `${url.origin}${url.pathname}`.slice(0, 500)
  } catch {
    return ''
  }
}
