// Hash routes shared by the shell and the screens. Kept apart from the components so the rules (which hashes exist, where an old link
// goes, which product a link names) live in one place and are tested without the interface (DEC-037).

import type { ApiEvent } from '../../shared/api'
import { OUTREACH_TABS, type OutreachTab } from '../../shared/outreach'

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

/**
 * The places of a product that the launch path points at. The first four are the tabs of Setup that are stages of the path (Positioning and
 * the audience's words are steps of Setup too, but nothing waits for them, so the path never points at them), `channels` is the Channels screen and
 * `results` the Overview; the launch path (`TAB_STAGE`, `tabAccent`) keys on these names.
 */
export const PRODUCT_TABS = ['sources', 'passport', 'analysis', 'goal', 'channels', 'results'] as const
export type ProductTab = (typeof PRODUCT_TABS)[number]

export function isProductTab(value: string | undefined): value is ProductTab {
  return PRODUCT_TABS.some((tab) => tab === value)
}

/** The account library (DEC-015). */
export const ACCOUNTS_HREF = '#/accounts'
/** What waits for the owner. */
export const INBOX_HREF = '#/inbox'
/** What happens in the channels. */
export const FEED_HREF = '#/feed'
/** How the current product is doing: goals and the metrics of its channels. */
export const OVERVIEW_HREF = '#/overview'
/** The form that makes a product: Setup with the new-product form open. */
export const NEW_PRODUCT_HREF = '#/setup/new'

/** Link to Setup, or to one of its tabs, for the current product. */
export function setupHref(tab?: SetupTab): string {
  return tab ? `#/setup/${tab}` : '#/setup'
}

const safeDecode = (value: string): string => {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

/** The path segments of a hash (as written), and the query after them. */
function splitHash(hash: string): { segments: string[]; query: URLSearchParams } {
  const body = hash.replace(/^#\/?/, '')
  const at = body.indexOf('?')
  return { segments: (at < 0 ? body : body.slice(0, at)).split('/').filter((segment) => segment !== ''), query: new URLSearchParams(at < 0 ? '' : body.slice(at + 1)) }
}

/** A product id given as a path segment (still percent-encoded): decoded and trimmed, and null when nothing is left. */
const idOf = (segment: string | undefined): string | null => (segment === undefined ? null : safeDecode(segment).trim() || null)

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
  const [first = '', second, third] = segments
  if (first === 'accounts') return { page: 'accounts', hash, productId: null, assistant: false, moved: false }

  let page: string = first
  let rest = segments.slice(1)
  let legacyProduct: string | null = null
  let keepQuery: URLSearchParams | null = null
  switch (first) {
    case 'attention':
      page = 'inbox'
      rest = []
      break
    case 'opportunities':
      page = 'feed'
      rest = []
      break
    case 'results':
      page = 'overview'
      rest = []
      break
    case 'publications':
      page = 'posts'
      legacyProduct = idOf(second)
      rest = []
      break
    case 'products':
      legacyProduct = idOf(second)
      if (third === 'channels') {
        const account = query.get('account')?.trim()
        page = 'channels'
        rest = []
        keepQuery = new URLSearchParams(account ? { account } : {})
      } else if (third === 'results') {
        page = 'overview'
        rest = []
      } else {
        page = 'setup'
        rest = isSetupTab(third) ? [third] : []
      }
      break
    default:
  }
  if (!isPageId(page)) return { page: null, hash, productId: null, assistant: false, moved: false }

  const rewritten = keepQuery ?? new URLSearchParams(query)
  const asked = rewritten.get('product')?.trim() || null
  rewritten.delete('product')
  const assistant = rewritten.get('assistant') === '1'
  rewritten.delete('assistant')
  const text = rewritten.toString()
  const canonical = `#/${[page, ...rest].join('/')}${text ? `?${text}` : ''}`
  return { page, hash: canonical, productId: asked ?? legacyProduct, assistant, moved: canonical !== hash }
}

/**
 * Link to a place of a product: a tab of Setup, the Channels screen (`accountId` is the account "Connect a channel" chooses first: the one
 * just added from there, BUG-063) or the Overview. Without a tab it is Setup. Without a product it is that place for the current product.
 */
export function productHref(productId: string | null | undefined, tab?: ProductTab, accountId?: string): string {
  const place = tab === 'channels' ? '#/channels' : tab === 'results' ? OVERVIEW_HREF : setupHref(tab)
  const query = new URLSearchParams()
  if (productId) query.set('product', productId)
  if (tab === 'channels' && accountId) query.set('account', accountId)
  const text = query.toString()
  return `${place}${text ? `?${text}` : ''}`
}

/** Link to Posts for one product (the last stage of a product's launch path), or for the current one. */
export function postsHref(productId?: string | null): string {
  return productId ? `#/posts?${new URLSearchParams({ product: productId }).toString()}` : '#/posts'
}

/** The Studio: the ideas a product keeps for its posts (DEC-103). */
export const STUDIO_HREF = '#/studio'

/** What the Studio shows beside the ideas: the workbench of an idea, or of a session on a topic; neither is the board alone. */
export interface StudioPlace {
  ideaId: string | null
  sessionId: string | null
}

/** Link to the Studio with the workbench open for an idea, or for a session (one started from a topic has no idea). A reload returns there. */
export function studioHref(place: Partial<StudioPlace> = {}): string {
  const query = new URLSearchParams()
  if (place.ideaId) query.set('idea', place.ideaId)
  else if (place.sessionId) query.set('session', place.sessionId)
  const text = query.toString()
  return `${STUDIO_HREF}${text ? `?${text}` : ''}`
}

/** Link to the page of an AI video in the Studio. */
export const reelHref = (reelId: string): string => `${STUDIO_HREF}?${new URLSearchParams({ video: reelId }).toString()}`

/** The AI video a link to the Studio asks for, or null. It fills the page: neither the ideas nor a workbench are shown beside it. */
export function studioVideoOf(hash: string): string | null {
  const route = resolveRoute(hash)
  return route.page === 'studio' ? splitHash(route.hash).query.get('video')?.trim() || null : null
}

/** The workbench a link to the Studio asks for. An idea wins over a session: the session of an idea is found by the idea. */
export function studioPlaceOf(hash: string): StudioPlace {
  const route = resolveRoute(hash)
  if (route.page !== 'studio') return { ideaId: null, sessionId: null }
  const query = splitHash(route.hash).query
  const ideaId = query.get('idea')?.trim() || null
  return { ideaId, sessionId: ideaId ? null : query.get('session')?.trim() || null }
}

/**
 * Link to Posts with the new-post form open for a session of the workbench ("Make the post" there): the form is told the idea and the angle
 * chosen in the session, and the saved post remembers them.
 */
export function postFromSessionHref(sessionId: string, productId: string): string {
  return `#/posts?${new URLSearchParams({ session: sessionId, product: productId }).toString()}`
}

/** The session a link to Posts asks the new-post form to be opened for, or null. */
export function postsSessionOf(hash: string): string | null {
  const route = resolveRoute(hash)
  return route.page === 'posts' ? splitHash(route.hash).query.get('session')?.trim() || null : null
}

/**
 * Link to Posts with the new-post form open for an idea of the Studio ("Make a post"): the form is told what the post is about and the saved post
 * remembers the idea. It names the idea's product, so the form opens for it whatever product was open.
 */
export function postFromIdeaHref(ideaId: string, productId: string): string {
  return `#/posts?${new URLSearchParams({ idea: ideaId, product: productId }).toString()}`
}

/** The idea a link to Posts asks the new-post form to be opened for, or null. */
export function postsIdeaOf(hash: string): string | null {
  const route = resolveRoute(hash)
  return route.page === 'posts' ? splitHash(route.hash).query.get('idea')?.trim() || null : null
}

/** What a link from an AI video asks the new-post form for: the form left open (`formKey`), a finished video to put in, or both. */
export interface PostsVideoAsk {
  formKey: string | null
  mediaId: string | null
}

/** Link back to the post form an AI video was started from, with the finished video when there is one; without a form it starts a new post. */
export function postsVideoHref(ask: Partial<PostsVideoAsk>): string {
  const query = new URLSearchParams()
  if (ask.formKey) query.set('form', ask.formKey)
  if (ask.mediaId) query.set('video', ask.mediaId)
  return `#/posts?${query.toString()}`
}

export function postsVideoOf(hash: string): PostsVideoAsk | null {
  const route = resolveRoute(hash)
  if (route.page !== 'posts') return null
  const query = splitHash(route.hash).query
  const formKey = query.get('form')?.trim() || null
  const mediaId = query.get('video')?.trim() || null
  return formKey || mediaId ? { formKey, mediaId } : null
}

/** Link to Posts with one post shown: `opportunityId` is the post, or one version of a post for several channels. */
export function postHref(opportunityId: string): string {
  return `#/posts?${new URLSearchParams({ post: opportunityId }).toString()}`
}

/** The post a link to Posts asks to be shown, or null. */
export function postsPostOf(hash: string): string | null {
  const route = resolveRoute(hash)
  return route.page === 'posts' ? splitHash(route.hash).query.get('post')?.trim() || null : null
}

/** Whether a link to Posts asks for the calendar (the Inbox item about dates ahead does). */
export function postsCalendarAsked(hash: string): boolean {
  return splitHash(hash).query.get('view') === 'calendar'
}

/** The account a link to the Channels screen asks "Connect a channel" to choose first, or null. */
export function channelsAccountOf(hash: string): string | null {
  const route = resolveRoute(hash)
  return route.page === 'channels' ? splitHash(route.hash).query.get('account')?.trim() || null : null
}

/** The pages of one channel (DEC-037): where it stands, what the AI plans for it, how often it prepares own posts, and how it is run. */
export const CHANNEL_TABS = ['status', 'results', 'plan', 'mix', 'settings'] as const
export type ChannelTab = (typeof CHANNEL_TABS)[number]

export const DEFAULT_CHANNEL_TAB: ChannelTab = 'status'

export function isChannelTab(value: string | undefined): value is ChannelTab {
  return CHANNEL_TABS.some((tab) => tab === value)
}

/** Link to one channel's page, on one of its tabs (the first one without a tab). */
export function channelHref(channelId: string, tab?: ChannelTab): string {
  return `#/channels/${encodeURIComponent(channelId)}${tab && tab !== DEFAULT_CHANNEL_TAB ? `/${tab}` : ''}`
}

export interface ChannelRoute {
  /** The channel whose page is asked for, or null for the list of channels. */
  channelId: string | null
  tab: ChannelTab
  /** The add-a-channel flow is open: `#/channels/new`, or the list asked for with an account just made for it (`?account=`, BUG-063). */
  adding: boolean
  /** `#/channels/new?platform=reddit`: the platform the flow starts on, or null. */
  platform: string | null
  /** `?account=`: the account the flow chooses first, or null. */
  accountId: string | null
  /** `#/channels/new?address=`: the address the flow starts with (a place found elsewhere), or null. */
  address: string | null
}

/** Link to the add-a-channel flow, on a platform when one is already chosen. */
export function channelsNewHref(platform?: string, address?: string): string {
  const query = new URLSearchParams()
  if (platform) query.set('platform', platform)
  if (address) query.set('address', address)
  const text = query.toString()
  return text ? `#/channels/new?${text}` : '#/channels/new'
}

/** Link to the People screen with a new person's form filled from a comment: who wrote it, where, and what they said. */
export function peopleNewHref(fields: { handle: string; platform?: string; where?: string; note?: string }): string {
  const query = new URLSearchParams({ new: '1', handle: fields.handle })
  if (fields.platform) query.set('platform', fields.platform)
  if (fields.where) query.set('where', fields.where)
  if (fields.note) query.set('note', fields.note)
  return `#/people?${query.toString()}`
}

/** What a link to the People screen asks the new person's form to start with, or null when it asks for no new person. */
export function peoplePrefillOf(hash: string): { handle: string; platform: string; where: string; note: string } | null {
  const route = resolveRoute(hash)
  if (route.page !== 'people') return null
  const { query } = splitHash(route.hash)
  if (query.get('new') !== '1') return null
  const text = (key: string): string => query.get(key)?.trim() ?? ''
  return { handle: text('handle'), platform: text('platform'), where: text('where'), note: text('note') }
}

/** What the Channels screen was asked to show: the list, or one channel on one of its tabs (an unknown tab is the first one). */
export function parseChannelHash(hash: string): ChannelRoute {
  const route = resolveRoute(hash)
  if (route.page !== 'channels') return { channelId: null, tab: DEFAULT_CHANNEL_TAB, adding: false, platform: null, accountId: null, address: null }
  const { segments, query } = splitHash(route.hash)
  const [, id, tab] = segments
  const accountId = query.get('account')?.trim() || null
  // A channel's id is never "new", so the word cannot hide a channel. An account asked for beside the list is the one just made for the flow.
  const adding = id === 'new' || (id === undefined && accountId !== null)
  return { channelId: adding ? null : idOf(id), tab: isChannelTab(tab) ? tab : DEFAULT_CHANNEL_TAB, adding, platform: query.get('platform')?.trim() || null, accountId, address: (adding && query.get('address')?.trim()) || null }
}

/** What Setup was asked to show: one of its tabs, or the new-product form. */
export interface SetupRoute {
  tab: SetupTab
  /** `#/setup/new`: the form that makes a product is open. */
  creating: boolean
}

export function parseSetupHash(hash: string): SetupRoute {
  const route = resolveRoute(hash)
  if (route.page !== 'setup') return { tab: DEFAULT_SETUP_TAB, creating: false }
  const [, second] = splitHash(route.hash).segments
  return { tab: isSetupTab(second) ? second : DEFAULT_SETUP_TAB, creating: second === 'new' }
}

/** What the Accounts section was asked to show: the new-account form (possibly with a role already filled in, or the product it was opened from), or one account. */
export interface AccountsRoute {
  adding: boolean
  /** `#/accounts/<accountId>`: the account to select. Null for the bare list and for the new-account form. */
  accountId: string | null
  /** `#/accounts/new?product=<productId>`: the product the form was opened from, which the app returns to afterwards. Only the form carries one. */
  productId: string | null
  role: { name: string; voice: string } | null
  /** `#/accounts/new?platform=reddit`: the platform the form starts on (the owner chose it in the add-a-channel flow); absent otherwise. */
  platform?: string
}

/** Link to one account of the Accounts section (the account an Inbox item is about). */
export function accountHref(accountId: string): string {
  return `${ACCOUNTS_HREF}/${encodeURIComponent(accountId)}`
}

/**
 * Link to the new-account form of the Accounts section. "Use this role" on the Channels screen passes the role along; the Channels screen
 * passes the product, so that the new account is made for it and the app returns to that screen afterwards.
 */
export function accountsNewHref(role?: { name: string; voice: string }, productId?: string, platform?: string): string {
  const params = new URLSearchParams()
  if (role) {
    params.set('name', role.name)
    params.set('voice', role.voice)
  }
  if (productId) params.set('product', productId)
  if (platform) params.set('platform', platform)
  const query = params.toString()
  return query ? `#/accounts/new?${query}` : '#/accounts/new'
}

/** Reads `#/accounts`, `#/accounts/<accountId>` and `#/accounts/new?name=…&voice=…&product=…`. */
export function parseAccountsHash(hash: string): AccountsRoute {
  const body = hash.replace(/^#\/?/, '')
  const at = body.indexOf('?')
  const segments = (at < 0 ? body : body.slice(0, at)).split('/').filter((segment) => segment !== '')
  const onAccounts = segments[0] === 'accounts'
  const adding = onAccounts && segments[1] === 'new'
  const params = new URLSearchParams(at < 0 ? '' : body.slice(at + 1))
  const name = params.get('name')?.trim() ?? ''
  return {
    adding,
    accountId: onAccounts && !adding && segments[1] ? safeDecode(segments[1]) : null,
    productId: adding ? params.get('product')?.trim() || null : null,
    role: adding && name ? { name, voice: params.get('voice')?.trim() ?? '' } : null,
    ...(adding && params.get('platform')?.trim() ? { platform: params.get('platform')!.trim() } : {})
  }
}

/** The five linked tabs of a research study (REQ-023). */
export const RESEARCH_TABS = ['assumptions', 'questions', 'answers', 'statistics', 'conclusions'] as const
export type ResearchTab = (typeof RESEARCH_TABS)[number]

export const DEFAULT_RESEARCH_TAB: ResearchTab = 'assumptions'

export function isResearchTab(value: string | undefined): value is ResearchTab {
  return RESEARCH_TABS.some((tab) => tab === value)
}

/** Link to Research, one study, or one tab of a study. */
export function researchHref(studyId?: string | null, tab?: ResearchTab): string {
  if (!studyId) return '#/research'
  return `#/research/${encodeURIComponent(studyId)}${tab && tab !== DEFAULT_RESEARCH_TAB ? `/${tab}` : ''}`
}

/** Link to the new-study form inside Research. */
export const RESEARCH_NEW_HREF = '#/research/new'

export interface ResearchRoute {
  studyId: string | null
  tab: ResearchTab
  creating: boolean
}

/** What Research was asked to show: the list, the new-study form, or one study on one of its five tabs. */
export function parseResearchHash(hash: string): ResearchRoute {
  const route = resolveRoute(hash)
  if (route.page !== 'research') return { studyId: null, tab: DEFAULT_RESEARCH_TAB, creating: false }
  const [, second, third] = splitHash(route.hash).segments
  const creating = second === 'new'
  return {
    studyId: creating ? null : idOf(second),
    tab: isResearchTab(third) ? third : DEFAULT_RESEARCH_TAB,
    creating
  }
}

/** Link to the customer answers of a study: the Answers tab, scrolled to them. */
export function customersHref(studyId: string): string {
  return `${researchHref(studyId, 'answers')}?customers=1`
}

/** Link to the open search plan of a study. */
export function searchPlanHref(studyId: string): string {
  return `${researchHref(studyId, 'answers')}?plan=1`
}

/** Whether the address asks for the open search plan. */
export function searchPlanAsked(hash: string): boolean {
  return splitHash(hash).query.get('plan') === '1'
}

/** Whether the address asks for the customer answers of the study. */
export function customersAsked(hash: string): boolean {
  return splitHash(hash).query.get('customers') === '1'
}

/** Link to one story of a study: the Answers tab with that story selected. */
export function storyHref(studyId: string, evidenceId: string): string {
  return `${researchHref(studyId, 'answers')}?${new URLSearchParams({ story: evidenceId }).toString()}`
}

/** The story the address asks to show, or null. */
export function storyAsked(hash: string): string | null {
  return splitHash(hash).query.get('story')?.trim() || null
}

/** The hash a `navigate` event from the main process asks the window to show (the "Settings…" menu item), or null for any other event or a malformed hash. */
export function navigateHashOf(event: ApiEvent): string | null {
  return event.type === 'navigate' && /^#\/\S*$/.test(event.hash) ? event.hash : null
}

/** Link to the work with companies: the list, one campaign, or one of its tabs. */
export function outreachHref(campaignId?: string | null, tab?: OutreachTab | 'import', companyId?: string): string {
  if (!campaignId) return '#/outreach'
  return `#/outreach/${encodeURIComponent(campaignId)}${tab ? `/${tab}` : ''}${companyId ? `?${new URLSearchParams({ company: companyId }).toString()}` : ''}`
}

/** Link to the new campaign: from a study's conclusion, or on the way to linking letters that were sent before. */
export function outreachNewHref(from: { studyId?: string; linking?: boolean } = {}): string {
  const query = new URLSearchParams()
  if (from.studyId) query.set('study', from.studyId)
  if (from.linking) query.set('then', 'import')
  const text = query.toString()
  return `#/outreach/new${text ? `?${text}` : ''}`
}

export interface OutreachRoute {
  creating: boolean
  studyId: string | null
  /** The letters are linked right after the campaign is made. */
  linking: boolean
  campaignId: string | null
  /** The tab named by the address; null lets the campaign choose the one with the next step. */
  tab: OutreachTab | null
  importing: boolean
  companyId: string | null
}

export function parseOutreachHash(hash: string): OutreachRoute {
  const none: OutreachRoute = { creating: false, studyId: null, linking: false, campaignId: null, tab: null, importing: false, companyId: null }
  const route = resolveRoute(hash)
  if (route.page !== 'outreach') return none
  const { segments, query } = splitHash(route.hash)
  const [, second, third] = segments
  if (second === 'new') return { ...none, creating: true, studyId: query.get('study')?.trim() || null, linking: query.get('then') === 'import' }
  return { ...none, campaignId: idOf(second), tab: OUTREACH_TABS.find((tab) => tab === third) ?? null, importing: third === 'import', companyId: query.get('company')?.trim() || null }
}
