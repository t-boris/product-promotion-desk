// What the connector can do on a channel: every claim comes from what the live page showed, and nothing is sent to find out.

import { TakeoverError, type BrowserPage, type ConnectorContext } from '../../core/ports'
import type { Capability } from '../../shared/types'
import type { CapabilityBuilder } from '../capabilities'
import { errorMessage } from '../text'
import { addressOf } from './address'
import type { PublishFlow, SiteProfile } from './profile'
import { probeSession, readItems, readMetrics, renderUrl, trustedUrl } from './profile-page'
import type { RawItem } from './reader'
import type { StoredProfile } from './store'
import { renderTemplate, type PlaceholderValues } from './templates'

/** The app cannot read the page back on a site it does not read, so a post is confirmed by the owner, never by the app (DEC-034). */
const OWN_POST_CONFIRMED_BY_OWNER = 'The app cannot read the page back, so after each post you confirm yourself that it is up.'

// ───────────────────────────── A channel the app does not read ─────────────────────────────

export interface UnreadChannel {
  host: string
  valid: StoredProfile | null
  latest: StoredProfile | null
  /** The app can look at the destination page after a post was sent. */
  canVerifyOwn: boolean
}

function whyUnread({ host, valid, latest }: UnreadChannel): string {
  if (valid?.profile) return `The channel address does not match any channel pattern of the "${valid.profile.name}" profile (v${valid.version}).`
  if (latest && !latest.valid) return `The newest stored profile for ${host} (v${latest.version}) is invalid: ${latest.errors.slice(0, 2).join('; ')}.`
  return `There is no site profile for ${host}.`
}

/**
 * The app cannot read this channel, so it is a channel for the owner's own posts (DEC-034): nothing is observed and no reply is possible. A post
 * is made by the AI in the account's browser on the owner's press. The app cannot read the page back, so the owner confirms it afterwards.
 */
export function assessUnreadChannel(b: CapabilityBuilder, channel: UnreadChannel): Capability[] {
  const what = channel.valid?.profile ? 'page' : 'site'
  const unread = `${whyUnread(channel)} The app does not read this ${what}, so nothing is observed and no reply is prepared here. A validated site profile (addresses, selectors, navigation steps) would let it read.`
  // The reason is told once, on the first row; the others say only that it is so.
  return b
    .set('read_posts', 'unavailable', unread)
    .set('publish_reply', 'unavailable', `No reply is prepared here: the app does not read this ${what}.`)
    .set(
      'publish_post',
      'needs_check',
      channel.canVerifyOwn
        ? "Your own posts: the AI makes them in the account's browser when you press Send, and the app checks the page afterwards."
        : `Your own posts: the AI makes them in the account's browser when you press Send. ${OWN_POST_CONFIRMED_BY_OWNER}`
    )
    .set(
      'verify_send',
      'needs_check',
      channel.canVerifyOwn
        ? 'After a post is sent, the app checks the destination page in the account browser to confirm it is up.'
        : `The app does not read this ${what}, so it cannot confirm a post by itself: you confirm it.`
    )
    .fillRemaining('unavailable', `The app does not read this ${what}.`)
    .build()
}

// ───────────────────────────── A channel its site profile describes ─────────────────────────────

/** One assessment under way: the page it looks at, the profile it reads with and the rows it fills. */
interface Assessment {
  b: CapabilityBuilder
  page: BrowserPage
  profile: SiteProfile
  channelUrl: string
}

export async function assessWithProfile(b: CapabilityBuilder, page: BrowserPage, profile: SiteProfile, ctx: ConnectorContext): Promise<Capability[]> {
  const look: Assessment = { b, page, profile, channelUrl: ctx.channel.url }
  await page.goto(ctx.channel.url, { timeoutMs: 30_000 })
  const login = await probeSession(page, profile)
  if (login.captcha) return b.fillRemaining('needs_user', 'The site shows a CAPTCHA. Open the browser, complete it on the page, then assess again.').build()
  if (!login.loggedIn) return b.fillRemaining('needs_user', 'The account is not signed in on this site. Open the browser, sign in on the page, then assess again.').build()

  // Reading: every claim below comes from selectors that actually matched on the live page.
  const discussions = await assessDiscussions(look)
  const withLink = discussions.find((d) => trustedUrl(profile, d.permalink))
  const comments = withLink ? await assessComments(look, withLink) : []
  if (!withLink) b.set('read_comments', 'needs_check', discussions.length > 0 ? 'No discussion exposed a trusted permalink to open.' : 'No discussion was available to open.')
  assessChangeDetection(b, discussions, comments)

  const sample = sampleValues(ctx, login.identity, { destination: withLink?.permalink, parentId: [...comments, ...discussions][0]?.id })
  await assessSending(look, sample)
  await assessReadBack(look, sample)
  await assessMetrics(look)
  return b.build()
}

/** What stands for the placeholders while the flows are only looked at: things seen on the page, or a harmless stand-in. */
function sampleValues(ctx: ConnectorContext, signedInAs: string, seen: { destination?: string; parentId?: string }): PlaceholderValues {
  return {
    channelUrl: ctx.channel.url,
    target: addressOf(ctx.channel.url),
    destination: seen.destination || ctx.channel.url,
    parentId: seen.parentId ?? 'x',
    identity: signedInAs || ctx.account.identity || 'x'
  }
}

async function assessDiscussions({ b, page, profile, channelUrl }: Assessment): Promise<RawItem[]> {
  try {
    const discussions = (await readItems(page, profile, profile.discussions, channelUrl, 10)).filter((i) => i.id)
    b.set(
      'read_posts',
      discussions.length > 0 ? 'verified' : 'needs_check',
      discussions.length > 0 ? `Read ${discussions.length} discussions with the profile selectors.` : 'The discussion list container was found but no discussion matched the item selector yet.'
    )
    return discussions
  } catch (error) {
    const detail = errorMessage(error)
    b.set('read_posts', 'needs_check', `Discussions could not be read: ${detail}. The site layout may have changed; review the profile.`)
    if (error instanceof TakeoverError) throw error
    return []
  }
}

async function assessComments({ b, page, profile }: Assessment, discussion: RawItem): Promise<RawItem[]> {
  try {
    const comments = (await readItems(page, profile, profile.comments, discussion.permalink, 30)).filter((i) => i.id)
    b.set(
      'read_comments',
      comments.length > 0 ? 'verified' : 'needs_check',
      comments.length > 0 ? `Read ${comments.length} comments from "${discussion.title.slice(0, 60)}".` : 'The comment container was found but the sampled discussion has no comments to verify the selectors on.'
    )
    return comments
  } catch (error) {
    if (error instanceof TakeoverError) throw error
    b.set('read_comments', 'needs_check', `Comments could not be read: ${errorMessage(error)}.`)
    return []
  }
}

function assessChangeDetection(b: CapabilityBuilder, discussions: RawItem[], comments: RawItem[]): void {
  const items = [...discussions, ...comments]
  const stable = items.length > 0 && new Set(items.map((i) => i.id)).size === items.length
  const timed = items.some((i) => i.time && !Number.isNaN(Date.parse(i.time)))
  const detectable = stable && timed && comments.length > 0
  b.set(
    'detect_changes',
    detectable ? 'verified' : 'needs_check',
    detectable
      ? 'Discussions and comments expose unique ids and timestamps, so new activity can be detected.'
      : 'Unique ids and timestamps were not observed for both discussions and comments yet.'
  )
}

/** Sending abilities are never verified here (no ticket exists during an assessment). */
async function assessSending({ b, page, profile }: Assessment, sample: PlaceholderValues): Promise<void> {
  for (const [key, flow, label] of [
    ['publish_post', profile.publish?.post, 'post'],
    ['publish_reply', profile.publish?.reply, 'reply']
  ] as const) {
    if (!flow) b.set(key, 'unavailable', `The site profile defines no steps for publishing a ${label}.`)
    else b.set(key, 'needs_check', await probeFlow(page, profile, flow, sample, label))
  }
}

/** Runs the read-only prefix of a flow (goto / waitFor up to the first write step) to see whether the UI is reachable. */
async function probeFlow(page: BrowserPage, profile: SiteProfile, flow: PublishFlow, sample: PlaceholderValues, label: string): Promise<string> {
  try {
    for (const step of flow.steps) {
      if (step.type === 'fill' || step.type === 'click') break
      if (step.type === 'goto') await page.goto(renderUrl(profile, step.url, sample), { timeoutMs: 30_000 })
      else if (!(await page.waitForSelector(renderTemplate(step.selector, sample, 'selector'), step.timeoutMs ?? 8_000))) {
        return `The ${label} flow is defined, but its element "${step.selector}" was not found. Sending is confirmed only by the first authorized send.`
      }
    }
  } catch (error) {
    if (error instanceof TakeoverError) throw error
    return `The ${label} flow could not be opened: ${errorMessage(error)}.`
  }
  return `The ${label} flow is defined and its starting page is reachable. It is confirmed by the first authorized send, never by a test message.`
}

/** Read-back of own content: whether a sent message can be found again. */
async function assessReadBack({ b, page, profile }: Assessment, sample: PlaceholderValues): Promise<void> {
  const own = profile.ownContent
  if (!own) return assessResultPage(b, profile)
  try {
    const items = await readItems(page, profile, own.reader, renderTemplate(own.url, sample, 'url'), 5)
    if (own.reader.time) b.set('verify_send', 'verified', `The account's own content list is readable (${items.length} items), so a sent message can be looked up.`)
    else b.set('verify_send', 'needs_check', `The account's own content list is readable (${items.length} items) but exposes no time, so an unconfirmed send could not be told from older content. Add a time field to the profile.`)
  } catch (error) {
    if (error instanceof TakeoverError) throw error
    b.set('verify_send', 'needs_check', `The account's own content could not be read: ${errorMessage(error)}.`)
  }
}

/** Without a page of own content, the result page of a flow is the only thing that can confirm a send. */
function assessResultPage(b: CapabilityBuilder, profile: SiteProfile): void {
  if (profile.publish?.post?.verify || profile.publish?.reply?.verify) {
    b.set('verify_send', 'needs_check', 'The profile describes how a result is recognized on the result page; it is proven by the first authorized send.')
  } else b.set('verify_send', 'unavailable', 'The profile defines no way to verify a send.')
}

async function assessMetrics({ b, page, profile, channelUrl }: Assessment): Promise<void> {
  if (!profile.metrics || profile.metrics.length === 0) {
    b.set('metrics', 'unavailable', 'The profile defines no metrics.')
    return
  }
  const readings = await readMetrics(page, profile, channelUrl)
  const seen = readings.filter((r) => r.available).map((r) => r.label)
  b.set('metrics', seen.length > 0 ? 'verified' : 'needs_check', seen.length > 0 ? `Readable: ${seen.join(', ')}.` : 'No metric from the profile could be read on the page.')
}
