// How a hash is read: which screens exist and where an address leads, the addresses of the old menu included. route.ts builds the links and
// says what each screen was asked to show.

/** The screens of the main menu in the order of the sidebar; Log and Settings are pinned to its bottom. */
export const PAGE_IDS = ['overview', 'review', 'inbox', 'feed', 'research', 'outreach', 'people', 'studio', 'posts', 'channels', 'accounts', 'setup', 'logs', 'settings'] as const
export type PageId = (typeof PAGE_IDS)[number]

export function isPageId(value: string | undefined): value is PageId {
  return PAGE_IDS.some((id) => id === value)
}

/** The tabs of Setup in display order: what is configured once for a product. */
export const SETUP_TABS = ['sources', 'passport', 'analysis', 'positioning', 'strategy', 'goal', 'words'] as const
export type SetupTab = (typeof SETUP_TABS)[number]

export const DEFAULT_SETUP_TAB: SetupTab = 'sources'

export function isSetupTab(value: string | undefined): value is SetupTab {
  return SETUP_TABS.some((tab) => tab === value)
}

/** A part of an address as it was before encoding; one that cannot be decoded stays as written. */
export const safeDecode = (value: string): string => {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

/** The path segments of a hash (as written), and the query after them. */
export function splitHash(hash: string): { segments: string[]; query: URLSearchParams } {
  const body = hash.replace(/^#\/?/, '')
  const at = body.indexOf('?')
  return { segments: (at < 0 ? body : body.slice(0, at)).split('/').filter((segment) => segment !== ''), query: new URLSearchParams(at < 0 ? '' : body.slice(at + 1)) }
}

/** A product id given as a path segment (still percent-encoded): decoded and trimmed, and null when nothing is left. */
export const idOf = (segment: string | undefined): string | null => (segment === undefined ? null : safeDecode(segment).trim() || null)

/** A value of the query, trimmed, and null when it is absent or empty. */
export const valueOf = (query: URLSearchParams, key: string): string | null => query.get(key)?.trim() || null

export interface ResolvedRoute {
  /** The screen, or null for a hash that names none: the shell shows the first screen then. */
  page: PageId | null
  /** The same address in its current form: an old address is rewritten to the new one and the product it names is taken out of it. */
  hash: string
  /** The product the address names (an old address, or `?product=`), or null: the current product stays as it is. */
  productId: string | null
  /** The address came from a notification of the assistant (`?assistant=1`): its panel is opened. */
  assistant: boolean
  /** `hash` differs from what was asked, so the shell replaces the address (no history entry). */
  moved: boolean
}

/** Where an address leads in the current menu, before the product and the assistant are taken out of its query. */
interface Destination {
  page: string
  /** The segments after the screen. */
  rest: string[]
  query: URLSearchParams
  /** The product an old address named in its path. */
  legacyProduct: string | null
}

/** The screens of the old menu that only changed their name (the products had tabs, see `oldProductDestination`). */
const RENAMED_PAGES = new Map<string, PageId>([
  ['attention', 'inbox'],
  ['opportunities', 'feed'],
  ['results', 'overview'],
  ['publications', 'posts']
])

/** `#/products[/<productId>[/<tab>]]` of the old menu: the tabs became screens of their own, or tabs of Setup. */
function oldProductDestination(product: string | undefined, tab: string | undefined, query: URLSearchParams): Destination {
  const legacyProduct = idOf(product)
  if (tab === 'channels') {
    const account = valueOf(query, 'account')
    return { page: 'channels', rest: [], query: new URLSearchParams(account ? { account } : {}), legacyProduct }
  }
  if (tab === 'results') return { page: 'overview', rest: [], query, legacyProduct }
  return { page: 'setup', rest: isSetupTab(tab) ? [tab] : [], query, legacyProduct }
}

function destinationOf(segments: string[], query: URLSearchParams): Destination {
  const [first = '', second, third] = segments
  if (first === 'products') return oldProductDestination(second, third, query)
  const renamed = RENAMED_PAGES.get(first)
  if (renamed) return { page: renamed, rest: [], query, legacyProduct: first === 'publications' ? idOf(second) : null }
  return { page: first, rest: segments.slice(1), query, legacyProduct: null }
}

/**
 * What a hash asks for. The menu changed (DEC-037), and every address of the old menu still lands on the right new screen, setting the
 * current product where the old address carried one:
 *
 * | Old | New |
 * |---|---|
 * | `#/attention` | `#/inbox` |
 * | `#/opportunities` | `#/feed` |
 * | `#/publications[/<productId>]` | `#/posts` |
 * | `#/products[/<productId>]` | `#/setup` |
 * | `#/products/<productId>/{sources,passport,analysis,goal}` | `#/setup/<tab>` |
 * | `#/products/<productId>/channels[?account=<accountId>]` | `#/channels[?account=<accountId>]` |
 * | `#/products/<productId>/results`, `#/results` | `#/overview` |
 *
 * A new address may carry `?product=<productId>`: "open this screen for that product". The Accounts screen keeps its own addresses, and its
 * `?product=` (the product the new-account form was opened from) is not this one, so it is never touched.
 */
export function resolveRoute(hash: string): ResolvedRoute {
  const { segments, query } = splitHash(hash)
  if (segments[0] === 'accounts') return { page: 'accounts', hash, productId: null, assistant: false, moved: false }

  const { page, rest, query: kept, legacyProduct } = destinationOf(segments, query)
  if (!isPageId(page)) return { page: null, hash, productId: null, assistant: false, moved: false }

  const rewritten = new URLSearchParams(kept)
  const asked = valueOf(rewritten, 'product')
  rewritten.delete('product')
  const assistant = rewritten.get('assistant') === '1'
  rewritten.delete('assistant')
  const text = rewritten.toString()
  const canonical = `#/${[page, ...rest].join('/')}${text ? `?${text}` : ''}`
  return { page, hash: canonical, productId: asked ?? legacyProduct, assistant, moved: canonical !== hash }
}
