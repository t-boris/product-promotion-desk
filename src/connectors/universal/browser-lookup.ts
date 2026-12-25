// Looking for a sent standalone post in the account's browser on platforms without a site profile. Read-only: the scripts and the
// rules that tell a fresh post from an old one are in browser-verify.ts; here are the page visits, the waits and what each dead end means.

import type { BrowserPage, Clock, ConnectorContext, PublishedRef, PublishRequest } from '../../core/ports'
import { CaptchaRequiredError, LoginRequiredError } from '../errors'
import { gateProbeScript, sessionProbeScript, type GateProbe, type SessionProbe } from '../page-scripts'
import { earliestCreation } from '../reconcile'
import {
  browserFeedVerifyScript,
  browserScrollScript,
  instagramPostVerifyScript,
  instagramProfileLinksScript,
  parseExactTimestampMs,
  pickFreshBrowserPost,
  postNeedles,
  type BrowserFeedProbe,
  type BrowserPostHit,
  type InstagramPostProbe,
  type InstagramProfileLinksProbe
} from './browser-verify'
import { SESSION_MIN_TEXT } from './session-check'

export interface LookPace {
  sleep: (ms: number) => Promise<void>
  /** Pause between two looks at the same page. */
  lookWaitMs: number
}

/** One search for a sent post: where it was sent, the text to recognize it by and the earliest time it can have. */
interface PostSearch extends LookPace {
  page: BrowserPage
  destination: string
  baseHost: string
  needles: string[]
  floor: number
  clock: Clock
}

/**
 * Read-only, profile-free verification for standalone posts on browser social channels (Facebook, Instagram, Threads, X, LinkedIn).
 * Throws on login/CAPTCHA walls, blank/unloaded pages, replies, or posts without distinctive text so "cannot check" never becomes "not published".
 */
export async function findPublishedInBrowser(ctx: ConnectorContext, request: PublishRequest, pace: LookPace): Promise<PublishedRef | null> {
  const floor = earliestCreation(request)
  if (request.kind !== 'post') {
    throw new Error('Without a site profile, only standalone posts can be checked on the page; check this reply manually.')
  }
  const needles = postNeedles(request)
  if (needles.length === 0) {
    throw new Error('This post has no distinctive caption text to look for on the page; check the page manually.')
  }
  const baseHost = webHostOf(request.destination)

  return ctx.session.withAgentControl(`find:${ctx.channel.id}`, async (page) => {
    const search: PostSearch = { ...pace, page, destination: request.destination, baseHost, needles, floor, clock: ctx.clock }
    if (baseHost === 'instagram.com' || baseHost.endsWith('.instagram.com')) return findInstagramPost(search)
    return findFeedPost(search)
  })
}

function webHostOf(destination: string): string {
  try {
    const dest = new URL(destination)
    if (dest.protocol !== 'https:' && dest.protocol !== 'http:') throw new Error('unsupported protocol')
    return dest.hostname.replace(/^www\./, '').toLowerCase()
  } catch {
    throw new Error(`The post destination is not a valid web address (${destination}); check the page manually.`)
  }
}

function freshPost(search: PostSearch, hits: BrowserPostHit[]): PublishedRef | null {
  return pickFreshBrowserPost(hits, search.floor, search.clock.now().getTime(), search.destination, search.baseHost)
}

/** Watches for a wall while a page is looked at several times. One look that asks to sign in may pass; two in a row are a verdict. */
class WallWatch {
  private readonly page: BrowserPage
  private readonly platformLabel: string
  private signedOutStreak = 0

  constructor(page: BrowserPage, platformLabel: string) {
    this.page = page
    this.platformLabel = platformLabel
  }

  /** Looks once and says whether the page asks to sign in. */
  async asksToSignIn(): Promise<boolean> {
    const gate = await this.page.read<GateProbe>(gateProbeScript())
    if (gate.captcha) {
      throw new CaptchaRequiredError(`${this.platformLabel} shows a human check. Complete it in the account browser, then check again.`)
    }
    const session = await this.page.read<SessionProbe>(sessionProbeScript())
    this.signedOutStreak = session.signedOut ? this.signedOutStreak + 1 : 0
    if (this.signedOutStreak >= 2) throw this.signedOut()
    return session.signedOut
  }

  /** After the last look: a page that was still asking to sign in is a signed-out one. */
  requireSignedIn(): void {
    if (this.signedOutStreak > 0) throw this.signedOut()
  }

  private signedOut(): LoginRequiredError {
    return new LoginRequiredError(`the account is not signed in on ${this.platformLabel}. Sign in in the account browser, then check again.`)
  }
}

// ───────────────────────────── Instagram ─────────────────────────────

/**
 * Instagram profile pages render a thumbnail grid without full captions. Load the profile, take the newest 1-4 post links
 * (non-pinned first), and inspect each post page for both a caption match and an authoritative timestamp at or after `floor`.
 */
async function findInstagramPost(search: PostSearch): Promise<PublishedRef | null> {
  await openInstagramProfile(search)
  const links = await instagramPostLinks(search)
  if (links.length === 0) return null

  let checkedPosts = 0
  for (const candidate of links) {
    const post = await readInstagramPost(search, candidate.url)
    if (post.bodyLength >= SESSION_MIN_TEXT || hasPostContent(post)) checkedPosts += 1

    if (post.matchedNeedle) {
      const hit = freshPost(search, [{ index: 0, matchedNeedle: post.matchedNeedle, isoTimes: post.isoTimes, timeLabels: post.timeLabels, permalink: candidate.url }])
      if (hit) return hit
    } else if (!candidate.pinned && isOlderThanAttempt(post, search.floor)) {
      // Non-pinned Instagram posts appear newest-first, so once one is older than the attempt there is no newer match behind it.
      break
    }
  }
  if (checkedPosts === 0) throw new Error('Instagram post pages stayed blank while checking; open the page to check manually.')
  return null
}

async function openInstagramProfile({ page, destination }: PostSearch): Promise<void> {
  await page.goto(destination, { timeoutMs: 30_000 })
  // Instagram sometimes bounces a freshly booted session through /accounts/onetap/ ("Save your login info?");
  // one direct re-navigation bypasses that interstitial cleanly.
  const landed = await page.url().catch(() => destination)
  if (/\/accounts\/onetap\b/i.test(landed)) {
    await page.goto(destination, { timeoutMs: 30_000 })
  }
}

/** The newest post links of the opened profile; empty only when the profile itself says that it has no posts. */
async function instagramPostLinks(search: PostSearch): Promise<InstagramProfileLinksProbe['links']> {
  const { page } = search
  const wall = new WallWatch(page, 'Instagram')
  let maxBodyLength = 0
  let emptyLooks = 0
  // Instagram renders the profile header before the GraphQL post grid hydrates; wait up to 10 looks (~9s on cold launch).
  for (let look = 0; look < 10; look++) {
    const signedOut = await wall.asksToSignIn()
    const probe = await page.read<InstagramProfileLinksProbe>(instagramProfileLinksScript())
    if (probe.bodyLength > maxBodyLength) maxBodyLength = probe.bodyLength
    if (probe.links.length > 0) {
      wall.requireSignedIn()
      return probe.links
    }
    emptyLooks = !signedOut && probe.emptyProfile ? emptyLooks + 1 : 0
    if (emptyLooks >= 2) return []
    if (look < 9) await search.sleep(search.lookWaitMs)
  }
  wall.requireSignedIn()
  throw await missingGridError(search, maxBodyLength)
}

/** Why no post grid was seen, although the profile did not say that it is empty. */
async function missingGridError({ page, destination }: PostSearch, maxBodyLength: number): Promise<Error> {
  const nowUrl = await page.url().catch(() => destination)
  if (/\/(challenge|consent|accounts\/suspended)\b/i.test(nowUrl)) {
    return new Error('Instagram showed an account check page instead of the profile. Open the page in the account browser to review it.')
  }
  if (maxBodyLength < SESSION_MIN_TEXT) return new Error('Instagram stayed blank while checking the profile; open the page to check manually.')
  return new Error('Instagram loaded the profile shell without showing the post grid yet; open the page or try checking again.')
}

async function readInstagramPost(search: PostSearch, url: string): Promise<InstagramPostProbe> {
  const { page } = search
  await page.goto(url, { timeoutMs: 30_000 })
  const wall = new WallWatch(page, 'Instagram')
  let post: InstagramPostProbe = { bodyLength: 0, matchedNeedle: null, isoTimes: [], timeLabels: [] }
  // On /p/<code>/, Instagram's sidebar + footer already exceed 250 chars before the post caption and <time> hydrate;
  // wait up to 8 looks (~7s) until the post caption or <time datetime> actually appears.
  for (let look = 0; look < 8; look++) {
    await wall.asksToSignIn()
    post = await page.read<InstagramPostProbe>(instagramPostVerifyScript(search.needles))
    if (hasPostContent(post)) break
    if (look < 7) await search.sleep(search.lookWaitMs)
  }
  wall.requireSignedIn()
  return post
}

const hasPostContent = (post: InstagramPostProbe): boolean => Boolean(post.matchedNeedle) || post.isoTimes.length > 0

function isOlderThanAttempt(post: InstagramPostProbe, floor: number): boolean {
  const exactMs = post.isoTimes.map(parseExactTimestampMs).filter((ms): ms is number => ms !== null)
  return exactMs.length > 0 && Math.min(...exactMs) < floor
}

// ───────────────────────────── Feeds: Facebook, Threads, X, LinkedIn ─────────────────────────────

/** The most that any look at a feed has seen: it tells a blank page and a page still loading from a page without the post. */
interface FeedSeen {
  bodyLength: number
  rawArticles: number
  loadedArticles: number
}

/**
 * How far the page is scrolled before a look (counted from 0): slightly, to wake up below-the-fold ProfileTimeline lazy loaders.
 */
const SCROLL_BEFORE_LOOK = new Map([[2, 600], [4, 1200]])

/**
 * Scans visible feed articles on Facebook / Threads / X / LinkedIn profiles and groups for a fresh post matching the approved caption.
 */
async function findFeedPost(search: PostSearch): Promise<PublishedRef | null> {
  const { page, baseHost } = search
  await page.goto(search.destination, { timeoutMs: 30_000 })
  const wall = new WallWatch(page, baseHost)
  const seen: FeedSeen = { bodyLength: 0, rawArticles: 0, loadedArticles: 0 }
  let loadedFeedLooks = 0
  // Facebook/Threads/X render profile headers and skeleton shimmer articles before real timeline posts hydrate;
  // only exit early once real loaded articles appear.
  for (let look = 0; look < 8; look++) {
    const scrollTo = SCROLL_BEFORE_LOOK.get(look)
    if (scrollTo !== undefined) await page.read<number>(browserScrollScript(scrollTo)).catch(() => 0)
    const signedOut = await wall.asksToSignIn()
    const probe = await page.read<BrowserFeedProbe>(browserFeedVerifyScript(search.needles))
    noteFeed(seen, probe)
    const hit = freshPost(search, probe.hits)
    if (hit) return hit
    if (!signedOut && probe.loadedArticleCount > 0 && look >= 3) loadedFeedLooks += 1
    if (loadedFeedLooks >= 2) return null
    if (look < 7) await search.sleep(search.lookWaitMs)
  }
  wall.requireSignedIn()
  requireDrawnFeed(seen, baseHost)
  return null
}

function noteFeed(seen: FeedSeen, probe: BrowserFeedProbe): void {
  if (probe.bodyLength > seen.bodyLength) seen.bodyLength = probe.bodyLength
  if (probe.articleCount > seen.rawArticles) seen.rawArticles = probe.articleCount
  if (probe.loadedArticleCount > seen.loadedArticles) seen.loadedArticles = probe.loadedArticleCount
}

function requireDrawnFeed(seen: FeedSeen, baseHost: string): void {
  if (seen.bodyLength < SESSION_MIN_TEXT) throw new Error(`The page on ${baseHost} stayed blank while checking; open the page to check manually.`)
  if (seen.loadedArticles === 0 && seen.rawArticles > 0) {
    throw new Error(`The page on ${baseHost} was still loading its posts; open the page or try checking again.`)
  }
}
