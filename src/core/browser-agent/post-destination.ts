// Where an approved post or reply may be published: whether a page of the site is the place the content was approved for, and what the shape of a
// destination's address says about its compose page, its community and what a reply answers.

const hostOf = (url: string): string => new URL(url).hostname.toLowerCase().replace(/^www\./, '')

const onHosts = (host: string, hosts: string[]): boolean => hosts.some((domain) => host === domain || host.endsWith(`.${domain}`))

const COMPOSER_DIALOG_HOSTS = ['instagram.com', 'facebook.com', 'fb.com', 'threads.net', 'threads.com']

/**
 * Whether the platform of this destination makes a new post in a dialog over its own pages (Instagram's Create, Facebook's composer,
 * Threads' composer), so that the form is not at an address of its own. A list of the platforms this application has recipes for, not
 * "everything that is not Reddit": a platform nobody has looked at gets the stricter rule.
 */
export function usesComposerDialog(destination: string): boolean {
  try {
    return onHosts(hostOf(destination), COMPOSER_DIALOG_HOSTS)
  } catch {
    return false
  }
}

/**
 * Whether the page the form is on is the place the content was approved for: a page of the platform whose path starts with the
 * destination's (the first two segments for a post: /r/name; the first four for a reply: /r/name/comments/id), and that carries every
 * query parameter the destination has. The compose page of a reply is the thread, a post's is the channel's submit page, so the paths
 * are compared by their beginning. A page the AI was led to by a link, or another channel's page, does not match.
 *
 * `places` are the other addresses the site gave the channel's own place when the application opened it (DEC-105: Facebook sends a Page's number
 * to its profile.php?id= address). A post's destination is the channel's address, so a page of one of these places is a place of the post too, by
 * the same rule. A reply's destination is a thread, which no place stands for.
 */
export function destinationMatches(pageUrl: string, destination: string, kind: 'post' | 'reply', hosts: string[], places: readonly string[] = []): boolean {
  if (matchesPlace(pageUrl, destination, kind, hosts)) return true
  return kind === 'post' && places.some((place) => matchesPlace(pageUrl, place, 'post', hosts))
}

/** The parts of an address's path, in lower case. */
const segmentsOf = (url: URL): string[] => url.pathname.split('/').filter((s) => s !== '').map((s) => s.toLowerCase())

/** Whether an address is a web page of the platform. */
const onPlatform = (url: URL, hosts: string[]): boolean => /^https?:$/.test(url.protocol) && onHosts(hostOf(url.href), hosts)

/** Whether a path begins with the wanted one. A destination with no path (the root of a site) is the root and nothing under it: the host alone is not a place. */
function pathIsUnder(have: string[], want: string[]): boolean {
  if (want.length === 0) return have.length === 0
  return want.every((segment, index) => have[index] === segment)
}

/** Whether an address has every query parameter of another, with the same values. */
const carriesQuery = (url: URL, wanted: URL): boolean => [...wanted.searchParams].every(([key, value]) => url.searchParams.get(key) === value)

function matchesPlace(pageUrl: string, destination: string, kind: 'post' | 'reply', hosts: string[]): boolean {
  try {
    const page = new URL(pageUrl)
    const wanted = new URL(destination)
    if (!onPlatform(page, hosts) || !onPlatform(wanted, hosts)) return false
    const have = segmentsOf(page)
    const want = segmentsOf(wanted).slice(0, kind === 'reply' ? 4 : 2)
    // A platform whose new-post form is a dialog over its own pages (Instagram's Create, Facebook's composer) has no compose address: for a post
    // there, the front page of the site is a place of the post too. Nowhere else: Reddit's community pages are its places, not its front page.
    if (kind === 'post' && have.length === 0 && usesComposerDialog(destination)) return true
    return pathIsUnder(have, want) && carriesQuery(page, wanted)
  } catch {
    return false
  }
}

/**
 * The community a destination of Reddit's shape (/r/<community>) names, and the page where a new post for it is written and published:
 * /r/<community>/submit (old.reddit.com/r/<sub>/submit, with ?selftext=true for a text post; www.reddit.com/r/<sub>/submit/?type=IMAGE for
 * a picture post: the shapes the connector opens). Null for a destination of any other shape: the application does not know where such a
 * site keeps its compose page, and does not guess.
 */
export function composePageOf(destination: string): string[] | null {
  try {
    const segments = segmentsOf(new URL(destination))
    return segments[0] === 'r' && segments[1] ? ['r', segments[1], 'submit'] : null
  } catch {
    return null
  }
}

/** Whether `pageUrl` is the compose page `composePageOf` names (the path only: the query, a fragment and a trailing slash do not matter). */
export function onComposePage(pageUrl: string, destination: string): boolean {
  const wanted = composePageOf(destination)
  if (!wanted) return true
  try {
    const have = segmentsOf(new URL(pageUrl))
    return have.length === wanted.length && wanted.every((segment, index) => have[index] === segment)
  } catch {
    return false
  }
}

/**
 * What a reply's destination says about the thing it answers, when the destination has Reddit's shape (/r/<sub>/comments/<post>/<slug>/
 * <comment>): the post's own name (t3_...) and, when the address names one, the comment's (t1_...). Null for any other shape.
 */
export function replyTarget(destination: string): { post: string; comment: string | null } | null {
  try {
    const segments = segmentsOf(new URL(destination))
    if (segments[0] !== 'r' || segments[2] !== 'comments' || !segments[3]) return null
    return { post: `t3_${segments[3]}`, comment: segments[5] ? `t1_${segments[5]}` : null }
  } catch {
    return null
  }
}

/** The community a destination of Reddit's shape names ("test" for /r/test), or null. */
export function communityOf(destination: string): string | null {
  return composePageOf(destination)?.[1] ?? null
}

const COMMUNITY_FIELD_NAME = /(?<![\p{L}\p{N}])(?:community|communities|subreddit|сообществ\p{L}*|sr)(?![\p{L}\p{N}])/iu
const COMMUNITY_FIELD_ROLE = /^(?:input:(?:text|search)|textbox|combobox|select)$/

/**
 * The community the form shows, when a field of the page says it clearly: a text box, a search box or a list named like a community whose
 * value is "r/name" (or a plain name of one word). A value of several words ("Choose a community") is a placeholder and says nothing.
 * Returns the names the fields show, in the lower case, without "r/"; empty when no field says one.
 */
export function communitiesShown(elements: { role: string; name: string; value?: string }[]): string[] {
  const shown: string[] = []
  for (const e of elements) {
    if (!COMMUNITY_FIELD_ROLE.test(e.role) || !COMMUNITY_FIELD_NAME.test(e.name) || !e.value) continue
    const value = e.value.trim().replace(/^\//, '')
    const prefixed = /^r\/([\w-]+)(?![\w-])/i.exec(value)
    const plain = /^[\w-]{2,21}$/.exec(value)
    const name = prefixed?.[1] ?? plain?.[0]
    if (name) shown.push(name.toLowerCase())
  }
  return shown
}
