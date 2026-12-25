// Capability assessment for a subreddit. Read-only: no ticket is available here, so nothing can be sent.
// A capability is 'verified' only when it was actually observed; sending abilities are never verified here.

import { TakeoverError, type BrowserPage, type ConnectorContext } from '../../core/ports'
import type { Capability, CapabilityStatus } from '../../shared/types'
import { CapabilityBuilder } from '../capabilities'
import { gateProbeScript, type GateProbe } from '../page-scripts'
import { errorMessage } from '../text'
import { RedditApi, type ApiOutcome } from './api'
import { membershipOf, type AboutInfo, type MappedThread, type RedditPost } from './mapping'
import { oldSubmitUrl, oldThreadUrl, SEL } from './selectors'
import { parseSubreddit, stripPrefix } from './target'

export interface Verdict {
  status: 'needs_check' | 'restricted' | 'unavailable'
  detail: string
}

/**
 * What the community's settings allow, before looking at any page. Pure. Only what the site itself enforces restricts anything: a banned account, an archived
 * community, a community only approved users post in. What a community's rules text says is never read for a restriction or a warning (DEC-050).
 */
export function postingVerdicts(sub: string, about: AboutInfo | null): { post: Verdict; reply: Verdict } {
  const pending = (what: string): Verdict => ({
    status: 'needs_check',
    detail: `No restriction found for ${what}. It is confirmed by the first authorized send, never by a test message.`
  })
  let post = pending('posting')
  const reply = pending('replying')
  if (!about) return { post, reply }

  if (about.subredditType === 'archived') {
    const archived: Verdict = { status: 'unavailable', detail: `r/${sub} is archived and read-only.` }
    return { post: archived, reply: archived }
  }
  if (about.userIsBanned) {
    const banned: Verdict = { status: 'restricted', detail: `This account is banned from r/${sub}.` }
    return { post: banned, reply: banned }
  }
  if (about.subredditType === 'restricted' && !about.userIsContributor) {
    post = { status: 'restricted', detail: `Only approved users can post in r/${sub}; this account is not approved.` }
  }
  if (about.submissionType === 'link' && post.status === 'needs_check') {
    post = { status: 'needs_check', detail: `r/${sub} accepts link posts only. ${post.detail}` }
  }
  return { post, reply }
}

/**
 * What the owner is told when Reddit did not give the post list: what it said, and whether the community's settings page could be read with the same sign-in,
 * so a refusal of one call is not taken for a broken sign-in. `member` false points at the Membership row. Pure.
 */
export function listingRefusal(sub: string, why: string, read: { about: boolean }, member: boolean | null): string {
  const said = `Reddit did not give the r/${sub} post list: ${why}.`
  const others = read.about
    ? " The community's own page and numbers were read with the same sign-in, so the sign-in works; only the post list was refused."
    : " The community's other pages were refused too."
  return `${said}${others}${member === false ? ` This account has not joined r/${sub} yet (see Membership).` : ''}`
}

/** The Membership row (DEC-029): whether the account has joined, in words that say what it means for this community. Pure. */
export function membershipRow(sub: string, about: AboutInfo | null, aboutReason: string): { status: CapabilityStatus; detail: string } {
  if (!about) return { status: 'needs_check', detail: `Membership is not known: the community's page could not be read (${aboutReason || 'no reason given'}).` }
  const { member, banned, access } = membershipOf(about)
  if (banned) return { status: 'restricted', detail: `This account is banned from r/${sub}.` }
  if (member === true) return { status: 'verified', detail: `This account is a member of r/${sub}.` }
  if (member === null) return { status: 'needs_check', detail: `Reddit did not say whether this account is a member of r/${sub}.` }
  if (access === 'private') {
    return { status: 'needs_user', detail: `r/${sub} is private: joining needs an invitation or approval, and the AI does not ask for it. Do it yourself in the account's browser.` }
  }
  return {
    status: 'needs_check',
    detail: `This account has not joined r/${sub}. Reading a public community does not need it; some communities want it for posting. Join in the account's browser, or press "Let the AI join".`
  }
}

async function attempt<T>(work: () => Promise<T>): Promise<{ ok: true; value: T } | { ok: false; reason: string }> {
  try {
    return { ok: true, value: await work() }
  } catch (error) {
    if (error instanceof TakeoverError) throw error
    return { ok: false, reason: errorMessage(error) }
  }
}

/** A read of Reddit's data where a call that threw is a refusal like any other: with a reason, and without an HTTP status (0). */
async function attemptRead<T>(work: () => Promise<ApiOutcome<T>>): Promise<ApiOutcome<T>> {
  const tried = await attempt(work)
  return tried.ok ? tried.value : { ok: false, status: 0, reason: tried.reason }
}

/** Reddit refused for good (not signed in, not allowed, not there), as opposed to a failure that may pass. */
const isDenied = (status: number): boolean => [401, 403, 404].includes(status)

async function reachable(page: BrowserPage, url: string, selector: string): Promise<{ ok: true } | { ok: false; reason: string }> {
  const loaded = await attempt(() => page.goto(url, { timeoutMs: 30_000 }))
  if (!loaded.ok) return { ok: false, reason: `could not open ${url}: ${loaded.reason}` }
  return (await page.waitForSelector(selector, 8_000)) ? { ok: true } : { ok: false, reason: `the form was not found on ${url}` }
}

/** Opens `url` and looks for `selector`. Reaching a form is not proof that sending works, so success keeps 'needs_check'. */
async function checkForm(page: BrowserPage, base: Verdict, url: string, selector: string, label: string): Promise<Verdict> {
  const check = await attempt(() => reachable(page, url, selector))
  if (check.ok && check.value.ok) return { status: 'needs_check', detail: `The ${label} is reachable. ${base.detail}` }
  const why = check.ok ? (check.value.ok ? '' : check.value.reason) : check.reason
  return { status: 'unavailable', detail: `The ${label} is not usable: ${why}.` }
}

export function needsUser(ctx: ConnectorContext, detail: string): Capability[] {
  return new CapabilityBuilder(ctx.clock.now()).fillRemaining('needs_user', detail).build()
}

/** The community's own page: its settings, and so whether the account joined. */
async function assessMembership(b: CapabilityBuilder, api: RedditApi, sub: string): Promise<AboutInfo | null> {
  const about = await attemptRead(() => api.about(sub))
  const info = about.ok ? about.value : null
  const joined = membershipRow(sub, info, about.ok ? '' : about.reason)
  b.set('membership', joined.status, joined.detail)
  return info
}

/** The rows that need the post list and the threads found through it. Returns the visible posts, none when the list was refused. */
async function assessReading(b: CapabilityBuilder, api: RedditApi, sub: string, about: AboutInfo | null): Promise<RedditPost[]> {
  const listing = await attemptRead(() => api.listing(sub, 10))
  if (!listing.ok) {
    const status = isDenied(listing.status) ? 'unavailable' : 'needs_check'
    b.set('read_posts', status, listingRefusal(sub, listing.reason || 'no reason given', { about: about !== null }, about ? about.userIsSubscriber : null))
    // One refused call is one problem: the rows that wait for it say so, and do not say it again.
    b.set('read_comments', status, 'Not tried: comments are found through the posts, and the post list could not be read (see Read posts).')
    b.set('detect_changes', 'needs_check', 'Not examined: it needs the post list (see Read posts).')
    return []
  }
  const posts = listing.value.filter((p) => !p.removed)
  b.set(
    'read_posts',
    'verified',
    posts.length > 0 ? `Read ${posts.length} recent posts from r/${sub}.` : `The r/${sub} listing is readable but the community has no visible posts yet.`
  )
  const thread = await assessComments(b, api, sub, posts)
  setChangeDetection(b, posts, thread)
  return posts
}

/** Reads the comments of one recent post. Returns its thread, or null when no comment was read. */
async function assessComments(b: CapabilityBuilder, api: RedditApi, sub: string, posts: RedditPost[]): Promise<MappedThread | null> {
  const withComments = posts.find((p) => (p.numComments ?? 0) > 0)
  if (!withComments) {
    b.set('read_comments', 'needs_check', 'No recent post with comments was found to read.')
    return null
  }
  const thread = await attemptRead(() => api.thread(sub, withComments.fullname))
  if (!thread.ok || thread.value.mapped.comments.length === 0) {
    const why = thread.ok ? 'the thread had no readable comments' : thread.reason
    b.set('read_comments', 'needs_check', `Comments could not be read: ${why}.`)
    return null
  }
  const { post, mapped } = thread.value
  b.set('read_comments', 'verified', `Read ${mapped.comments.length} comments from "${post.title.slice(0, 60)}".`)
  return thread.value
}

/** New activity is found by comparing ids and times, so both must have been seen on posts and on comments. */
function setChangeDetection(b: CapabilityBuilder, posts: RedditPost[], thread: MappedThread | null): void {
  const postsStable = posts.length > 0 && posts.every((p) => p.fullname && p.createdAt)
  const commentsStable = thread !== null && thread.mapped.comments.every((c) => c.externalId && c.postedAt)
  if (postsStable && commentsStable) {
    b.set('detect_changes', 'verified', 'Posts and comments carry stable ids and creation times, so new activity can be detected by comparing them.')
  } else if (postsStable) {
    b.set('detect_changes', 'needs_check', 'Posts carry stable ids and creation times; comment ids were not observed yet (no thread with comments was readable).')
  } else {
    b.set('detect_changes', 'needs_check', 'No posts were available to examine stable ids and timestamps.')
  }
}

/** The account's own history: the path by which a send is verified. */
async function assessVerification(b: CapabilityBuilder, api: RedditApi, identity: string): Promise<void> {
  const ownPosts = await attemptRead(() => api.ownSubmitted(identity, 5))
  const ownComments = await attemptRead(() => api.ownComments(identity, 5))
  if (ownPosts.ok && ownComments.ok) {
    b.set('verify_send', 'verified', `The account's own posts and comments can be read back (u/${identity}). The first real send will be matched against them.`)
  } else {
    b.set('verify_send', 'needs_check', `The account's own submissions could not be read back (u/${identity}); send results would stay unconfirmed.`)
  }
}

function setMetrics(b: CapabilityBuilder, about: AboutInfo | null, posts: RedditPost[]): void {
  const seen: string[] = []
  if (about?.subscribers != null) seen.push('subscribers')
  if (posts.some((p) => p.score !== null)) seen.push('post scores', 'comment counts')
  if (about?.activeUsers != null) seen.push('active users')
  if (seen.length > 0) {
    b.set('metrics', 'verified', `Readable: ${seen.join(', ')}. Anything Reddit hides is shown as unavailable, never as zero.`)
  } else {
    b.set('metrics', 'needs_check', 'No platform metric was observable yet.')
  }
}

/** The account's inbox (DEC-039): read-only, one small listing. A refusal of it never touches the other rows. */
async function assessInbox(b: CapabilityBuilder, api: RedditApi): Promise<void> {
  const inbox = await attemptRead(() => api.inbox('inbox', 1))
  if (inbox.ok) {
    b.set('read_inbox', 'verified', 'The account\'s inbox can be read, so replies to it and mentions of it can be collected.')
    return
  }
  const status = isDenied(inbox.status) ? 'unavailable' : 'needs_check'
  b.set('read_inbox', status, `The account's inbox could not be read (${inbox.reason || 'no reason given'}), so replies to it and mentions of it are not collected.`)
}

/** The forms a post and a reply are sent through: reachability only, nothing is typed or clicked. A form the site's own settings close is not opened. */
async function assessForms(b: CapabilityBuilder, page: BrowserPage, sub: string, about: AboutInfo | null, posts: RedditPost[]): Promise<void> {
  const verdicts = postingVerdicts(sub, about)
  const post = verdicts.post.status === 'needs_check' ? await checkForm(page, verdicts.post, oldSubmitUrl(sub, 'self'), SEL.postForm, 'submit form') : verdicts.post
  const reply = verdicts.reply.status === 'needs_check' ? await checkReplyForm(page, verdicts.reply, sub, posts) : verdicts.reply
  b.set('publish_post', post.status, post.detail)
  b.set('publish_reply', reply.status, reply.detail)
}

async function checkReplyForm(page: BrowserPage, base: Verdict, sub: string, posts: RedditPost[]): Promise<Verdict> {
  const open = posts.find((p) => !p.locked && !p.archived)
  if (!open) return { ...base, detail: `No open thread was available to inspect the comment form. ${base.detail}` }
  return checkForm(page, base, oldThreadUrl(sub, stripPrefix(open.fullname)), SEL.commentBox, 'comment form')
}

export async function assessSubreddit(ctx: ConnectorContext): Promise<Capability[]> {
  const sub = parseSubreddit(ctx.channel.target)
  if (!sub) throw new Error(`Channel target is not a subreddit: ${ctx.channel.target}`)
  const b = new CapabilityBuilder(ctx.clock.now())

  return ctx.session.withAgentControl(`assess:${ctx.channel.id}`, async (page) => {
    const api = new RedditApi(page)
    await page.goto(ctx.channel.url, { timeoutMs: 30_000 })
    const gate = await page.read<GateProbe>(gateProbeScript())
    if (gate.captcha) return needsUser(ctx, 'Reddit shows a CAPTCHA. Open the browser, complete it on the page, then assess again.')
    if (gate.blocked) return b.fillRemaining('needs_check', 'Reddit is throttling or blocking this browser right now. Try again later.').build()

    const identity = await api.me()
    if (!identity) return needsUser(ctx, 'The account is not signed in to Reddit. Open the browser, sign in on the page, then assess again.')

    // The community's own page is read first: a refused post list is explained by what else the same sign-in could read.
    const about = await assessMembership(b, api, sub)
    const posts = await assessReading(b, api, sub, about)
    await assessVerification(b, api, identity)
    setMetrics(b, about, posts)
    await assessInbox(b, api)
    await assessForms(b, page, sub, about, posts)
    return b.build()
  })
}
