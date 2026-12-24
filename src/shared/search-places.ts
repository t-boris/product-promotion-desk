// The places of a study's search plan (DEC-005 of marketing-assistant). A preferred place is words for the AI and only guides it. An
// excluded place is the address of a site, or of a part of one, so that the program itself can tell which found pages belong to it.

export interface PreferredPlace {
  place: string
  why: string
}

export const PLACE_LIMITS = { places: 12, place: 160, why: 240, address: 200 } as const

/** A host with a real ending, and optionally a path: `reddit.com`, `reddit.com/r/parenting`. */
function parts(raw: string): { host: string; path: string } | null {
  const text = raw.trim()
  if (!text || /\s/.test(text) || text.length > PLACE_LIMITS.address) return null
  let url: URL
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`)
  } catch {
    return null
  }
  if ((url.protocol !== 'https:' && url.protocol !== 'http:') || url.username || url.password || url.port) return null
  const host = url.hostname.toLowerCase().replace(/^www\./, '').replace(/\.$/, '')
  if (!/^(?:[a-z0-9-]+\.)+(?:[a-z]{2,}|xn--[a-z0-9-]+)$/.test(host)) return null
  return { host, path: url.pathname.toLowerCase().replace(/\/+$/, '') }
}

/** The stored form of an excluded place, or null when the text is not the address of a site. */
export function excludedPlace(raw: unknown): string | null {
  const found = typeof raw === 'string' ? parts(raw) : null
  return found ? `${found.host}${found.path}` : null
}

/** Other addresses of the same site: a ban of the site covers them too. */
const SAME_SITE: Record<string, string> = { 'redd.it': 'reddit.com', 'youtu.be': 'youtube.com', 'fb.com': 'facebook.com', 'twitter.com': 'x.com', 'threads.net': 'threads.com' }

function siteOf(host: string): string {
  for (const [alias, site] of Object.entries(SAME_SITE)) if (host === alias || host.endsWith(`.${alias}`)) return site
  return host
}

/** Whether a host is a site or a subdomain of it. */
const within = (host: string, site: string): boolean => siteOf(host) === siteOf(site) || siteOf(host).endsWith(`.${siteOf(site)}`)

/** The excluded place an address belongs to (the site, any subdomain of it, or the named part of it), or null. */
export function excludedBy(address: string, excluded: readonly string[]): string | null {
  const page = parts(address.replace(/[?#].*$/, '').slice(0, PLACE_LIMITS.address)) ?? hostOnly(address)
  if (!page) return null
  return excluded.find((entry) => {
    const ban = parts(entry)
    if (!ban) return false
    return within(page.host, ban.host) && (ban.path === '' || page.path === ban.path || page.path.startsWith(`${ban.path}/`))
  }) ?? null
}

/** Whether an address may belong to an excluded part of its site: it is on that site, and does not itself name another part of the same kind. `named`: the address is the one of a community, which at the root of a site is a part by itself. */
export function maybeExcluded(address: string, excluded: readonly string[], named = false): boolean {
  const page = hostOnly(address)
  if (!page) return false
  return excluded.some((entry) => {
    const ban = parts(entry)
    if (!ban?.path || !within(page.host, ban.host)) return false
    // "/r/parenting" stands beside "/r/miami"; at the root of a site the first word of an address need not be a part of it.
    const beside = ban.path.slice(0, ban.path.lastIndexOf('/') + 1)
    return beside === '/' ? !named : !page.path.startsWith(beside)
  })
}

/** The address of a community as a page or a search result names it ("r/parenting", "/r/parenting", a full address), on the site of `page`; null when it names none. */
export function communityAddress(raw: unknown, page: string): string | null {
  const text = typeof raw === 'string' ? raw.trim() : ''
  if (!text || /\s/.test(text)) return null
  try {
    const { origin } = new URL(page)
    const url = /^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? new URL(text) : /^[^/]+\.[a-z]{2,}(?:\/|$)/i.test(text) ? new URL(`https://${text}`) : new URL(`/${text.replace(/^\/+/, '')}`, origin)
    const [named, own] = [hostOnly(url.href)!, hostOnly(page)!]
    return named.path && (within(named.host, own.host) || within(own.host, named.host)) ? url.href : null
  } catch {
    return null
  }
}

/** The host and path of an address too long or unusual for a typed place. */
function hostOnly(address: string): { host: string; path: string } | null {
  try {
    const url = new URL(address)
    return { host: url.hostname.toLowerCase().replace(/^www\./, '').replace(/\.$/, ''), path: url.pathname.toLowerCase().replace(/\/+$/, '') }
  } catch {
    return null
  }
}
