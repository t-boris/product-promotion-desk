// Pure helpers for addresses, partitions and the user agent. No Electron imports, so they are unit-tested.

/**
 * Normalizes an address typed by the user or produced by a connector. Only http(s) is allowed, and an address
 * that embeds credentials (https://user:pass@host) is refused: passwords are typed on the site's own page only.
 */
export function normalizeBrowserUrl(input: string): string {
  const text = input.trim()
  if (!text) throw new Error('No address to open')
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(text) && !/^https?:\/\//i.test(text)) throw new Error('Only http and https addresses can be opened')
  if (/^(javascript|data|file|blob|about|mailto|vbscript|chrome|devtools):/i.test(text)) throw new Error('Only http and https addresses can be opened')
  let url: URL
  try {
    url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`)
  } catch {
    throw new Error(`Not a valid address: ${text}`)
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('Only http and https addresses can be opened')
  if (url.username || url.password) throw new Error('Addresses with embedded credentials are not accepted')
  if (!url.hostname) throw new Error(`Not a valid address: ${text}`)
  return url.href
}

const PARTITION = /^persist:[A-Za-z0-9_.:-]{1,120}$/

/**
 * The persistent partition for an account. A name without the `persist:` prefix would be an in-memory session
 * that forgets the login on restart, so the prefix is added consistently and anything else is refused.
 */
export function persistentPartition(partition: string): string {
  const name = partition.startsWith('persist:') ? partition : `persist:${partition}`
  if (!PARTITION.test(name)) throw new Error(`Invalid browser partition name: ${partition}`)
  return name
}

/** The session of a visit to a website for a video: only such a name, so that a visit can neither use nor erase the session of an account. */
export function visitPartition(partition: string): string {
  if (!/^persist:reel-[A-Za-z0-9_-]{1,100}$/.test(partition)) throw new Error(`Not a session of a visit: ${partition}`)
  return partition
}

/** The sub-domains a site's pages are served from besides its own name (Facebook: www, m, web): their storage is the site's too. */
const SITE_SUBDOMAINS = ['', 'www.', 'm.', 'web.', 'mobile.']

/**
 * The origins whose data is a site's, for erasing it (DEC-105): each host with the sub-domains its pages use, over https. Cookies are kept by the
 * browser per domain, not per origin, so these cover the cookies of every sub-domain of the hosts as well.
 */
export function siteOrigins(hosts: string[]): string[] {
  const names = hosts.map((host) => host.trim().toLowerCase().replace(/^\.+|\.+$/g, '')).filter((host) => /^[a-z0-9.-]+\.[a-z]{2,}$/.test(host))
  return [...new Set(names.flatMap((host) => SITE_SUBDOMAINS.map((sub) => `https://${sub}${host}`)))]
}

/** Whether a cookie's domain (".facebook.com", "www.facebook.com") belongs to one of the hosts. */
export function cookieOfHosts(domain: string, hosts: string[]): boolean {
  const name = domain.trim().toLowerCase().replace(/^\./, '')
  return hosts.some((host) => name === host || name.endsWith(`.${host}`))
}

/** Chromium user-agent tokens kept when removing the Electron/app tokens. */
const BROWSER_TOKENS = /^(Mozilla|AppleWebKit|Chrome|Safari|Version|Gecko|Mobile)\//
const PAREN_GROUP = /^\(.*\)$/

/**
 * The page is a real Chromium, so it presents itself as plain Chromium instead of "Electron/x" plus the app
 * name: several sites refuse sign-in inside anything that announces itself as an embedded Electron shell.
 */
export function cleanUserAgent(userAgent: string): string {
  // Group "(Macintosh; Intel Mac OS X ...)" and "(KHTML, like Gecko)" stay together although they contain spaces.
  const tokens = userAgent.match(/\([^)]*\)|\S+/g) ?? []
  return tokens.filter((token) => PAREN_GROUP.test(token) || BROWSER_TOKENS.test(token)).join(' ')
}

/** Electron rejects loadURL with ERR_ABORTED (-3) when a redirect or another navigation superseded it. */
export function isAbortedNavigation(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error)
  return /ERR_ABORTED|\(-3\)/.test(message)
}
