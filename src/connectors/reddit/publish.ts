// Publishing by driving Reddit's real forms through the controlled browser page.
// Authorization is layered: this module checks the ticket first, and every write call on the page
// (fill / click / uploadFile) verifies it again. After the submit click the outcome is always read back
// from Reddit itself; "confirmed" is never assumed from the click.

import { existsSync, statSync } from 'node:fs'
import {
  SessionChangedError,
  TakeoverError,
  type BrowserPage,
  type ConnectorContext,
  type PublishedRef,
  type PublishOutcome,
  type PublishRequest,
  type SendTicket
} from '../../core/ports'
import { CaptchaRequiredError, LoginRequiredError } from '../errors'
import { sha256OfFile } from '../files'
import { createdMs, earliestCreation } from '../reconcile'
import { errorMessage, sameText } from '../text'
import { ensureRedditOrigin, RedditApi } from './api'
import { CAPTCHA_HINT, captchaShown, refusalError } from './auth'
import type { OwnComment, RedditPost } from './mapping'
import { formErrorsScript, imageSubmitUrl, oldSubmitUrl, oldThreadUrl, postedReplyScript, SEL } from './selectors'
import { isFullname, parseSubreddit, postIdFromUrl, stripPrefix } from './target'

export interface RedditRuntime {
  sleep(ms: number): Promise<void>
  /** Polling cadence and limits while waiting for Reddit to answer a submission. */
  pollMs: number
  submitTimeoutMs: number
  imageSubmitTimeoutMs: number
  readBackTries: number
  readBackDelayMs: number
}

export const DEFAULT_RUNTIME: RedditRuntime = {
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  pollMs: 750,
  submitTimeoutMs: 20_000,
  imageSubmitTimeoutMs: 60_000,
  readBackTries: 4,
  readBackDelayMs: 2_000
}

type Attachment = PublishRequest['attachments'][number]

const MAX_IMAGE_BYTES = 20 * 1024 * 1024

const failed = (error: string): PublishOutcome => ({ status: 'failed', error })

/** The form's own error messages as a definite failure; a demanded CAPTCHA is reported as such so the person can solve it. */
function rejection(what: 'post' | 'reply', errors: string[]): string {
  const text = errors.join('; ')
  return /captcha/i.test(text) ? new CaptchaRequiredError(`Reddit asks for a CAPTCHA before it accepts the ${what}: ${text}`).message : `Reddit rejected the ${what}: ${text}`
}
const unknown = (error: string): PublishOutcome => ({ status: 'unknown', error })

function isInCommunity(destination: string, sub: string): boolean {
  return parseSubreddit(destination)?.toLowerCase() === sub.toLowerCase()
}

/** Validates what can be checked without touching the page. Returns an error message, or null. */
export function validateRequest(request: PublishRequest, sub: string): string | null {
  if (!isInCommunity(request.destination, sub)) return `Destination ${request.destination} is not in r/${sub}.`
  return request.kind === 'reply' ? validateReply(request) : validatePost(request)
}

function validateReply(request: PublishRequest): string | null {
  if (!request.parentExternalId || !isFullname(request.parentExternalId)) return 'A reply needs the Reddit id of the post or comment being answered.'
  if (!postIdFromUrl(request.destination)) return 'The reply destination must be a thread or comment URL.'
  if (!request.text.trim()) return 'The reply text is empty.'
  if (request.attachments.length > 0 || request.link) return 'Replies cannot carry attachments or links on their own.'
  return null
}

function validatePost(request: PublishRequest): string | null {
  const hasText = request.text.trim() !== ''
  if (!request.title?.trim()) return 'A Reddit post needs a title.'
  if (request.attachments.length > 1) return 'Only one image per post is supported.'
  if (request.attachments.length === 1 && (request.link || hasText)) return 'An image post cannot also carry a link or body text on Reddit.'
  return request.link ? validateLinkPost(request.link, hasText) : null
}

function validateLinkPost(link: string, hasText: boolean): string | null {
  if (hasText) return 'A link post cannot also carry body text on Reddit.'
  return /^https?:\/\//i.test(link) ? null : 'The link must start with http:// or https://.'
}

/** What was approved for sending, checked as far as it can be without the page. */
interface ApprovedSend {
  ticket: SendTicket
  request: PublishRequest
  sub: string
  /** The username the account must be signed in as. */
  identity: string
  runtime: RedditRuntime
}

/** An approved send on a page that is signed in as the right account. */
interface Submission extends ApprovedSend {
  page: BrowserPage
  api: RedditApi
  /** Called right before the submit click: from then on a failure no longer proves that nothing was sent. */
  markSubmitted(): void
}

export async function publishToReddit(
  ctx: ConnectorContext,
  ticket: SendTicket,
  request: PublishRequest,
  runtime: RedditRuntime
): Promise<PublishOutcome> {
  // First line of defence (the page methods verify the ticket again on every write).
  ctx.tickets.assertValid(ticket, { accountId: ctx.account.id, destination: request.destination })

  const sub = parseSubreddit(ctx.channel.target)
  if (!sub) return failed(`Channel target is not a subreddit: ${ctx.channel.target}`)
  const invalid = validateRequest(request, sub)
  if (invalid) return failed(invalid)
  const identity = ctx.account.identity
  if (!identity) return failed('The account identity is not confirmed yet. Check the login first.')

  try {
    return await ctx.session.withAgentControl(`publish:${ctx.channel.id}`, (page) => sendOnPage(page, ctx.channel.url, { ticket, request, sub, identity, runtime }))
  } catch (error) {
    // withAgentControl itself refused (user holds the browser) or could not open the page: nothing was sent.
    return failed(errorMessage(error))
  }
}

async function sendOnPage(page: BrowserPage, channelUrl: string, approved: ApprovedSend): Promise<PublishOutcome> {
  let submitted = false
  const markSubmitted = (): void => {
    submitted = true
  }
  try {
    await ensureRedditOrigin(page, channelUrl)
    const api = new RedditApi(page)
    const problem = await signInProblem(page, api, approved.identity)
    if (problem) return failed(problem)
    const submission: Submission = { ...approved, page, api, markSubmitted }
    return approved.request.kind === 'reply' ? await sendReply(submission) : await sendPost(submission)
  } catch (error) {
    return outcomeOfError(error, submitted)
  }
}

/** Why this page cannot send as `identity`, or null. Nothing has been typed yet, so a wall in front of Reddit is a definite, recognizable failure. */
async function signInProblem(page: BrowserPage, api: RedditApi, identity: string): Promise<string | null> {
  if (await captchaShown(page)) return new CaptchaRequiredError(CAPTCHA_HINT).message
  const signedIn = await api.me()
  if (!signedIn) return new LoginRequiredError('the account is not signed in to Reddit.').message
  if (signedIn.toLowerCase() !== identity.toLowerCase()) return `Signed in as u/${signedIn}, not the configured account u/${identity}.`
  return null
}

function outcomeOfError(error: unknown, submitted: boolean): PublishOutcome {
  // The session refused a write before it reached the page: the owner used a sign-in or sign-out page of the account meanwhile (DEC-038). Nothing was typed or pressed by this write, so nothing was submitted, even when it was the submit click.
  if (error instanceof SessionChangedError) return failed(error.message)
  // After the submit click an exception proves nothing: the post may or may not exist.
  if (submitted) return unknown(`The submission was made but its result could not be confirmed: ${errorMessage(error)}`)
  if (error instanceof TakeoverError) return failed('The user took control of the browser before anything was submitted.')
  return failed(errorMessage(error))
}

// ───────────────────────────── After the submit click ─────────────────────────────

/** What the page showed after the click: the id of the new thing, or the outcome when it showed none. */
type Appeared = { id: string } | { outcome: PublishOutcome }

/** Reads the new thing back from Reddit, which may need a moment to list it. The first answer that holds it is the one that counts. */
async function readBack<T>(runtime: RedditRuntime, read: () => Promise<T | undefined>): Promise<T | undefined> {
  for (let attempt = 0; attempt < runtime.readBackTries; attempt += 1) {
    if (attempt > 0) await runtime.sleep(runtime.readBackDelayMs)
    const thing = await read()
    if (thing) return thing
  }
  return undefined
}

// ───────────────────────────── Posts ─────────────────────────────

function sendPost(submission: Submission): Promise<PublishOutcome> {
  const title = (submission.request.title ?? '').trim()
  const image = submission.request.attachments[0]
  return image ? sendImagePost(submission, title, image) : sendTextOrLinkPost(submission, title)
}

async function sendImagePost(submission: Submission, title: string, image: Attachment): Promise<PublishOutcome> {
  const { page, ticket, sub, runtime } = submission
  const problem = await checkAttachment(image)
  if (problem) return failed(problem)
  await page.goto(imageSubmitUrl(sub), { timeoutMs: 30_000 })
  if (!(await page.waitForSelector(SEL.imageFile, 12_000))) {
    return failed('The image upload form was not found (the Reddit page layout may have changed).')
  }
  await page.uploadFile(SEL.imageFile, image.path, ticket)
  await page.fill(SEL.imageTitle, title, ticket)
  submission.markSubmitted()
  await page.click(SEL.imageSubmit, ticket)
  return confirmPost(submission, runtime.imageSubmitTimeoutMs, 'body')
}

async function sendTextOrLinkPost(submission: Submission, title: string): Promise<PublishOutcome> {
  const { page, ticket, request, sub, runtime } = submission
  await page.goto(oldSubmitUrl(sub, request.link ? 'link' : 'self'), { timeoutMs: 30_000 })
  if (!(await page.waitForSelector(SEL.postForm, 10_000))) {
    return failed('The submit form was not found (posting may not be allowed here, or the Reddit page layout changed).')
  }
  await page.fill(SEL.postTitle, title, ticket)
  if (request.link) await page.fill(SEL.postUrl, request.link, ticket)
  else if (request.text.trim()) await page.fill(SEL.postText, request.text, ticket)
  submission.markSubmitted()
  await page.click(SEL.postSubmit, ticket)
  return confirmPost(submission, runtime.submitTimeoutMs, 'form#newlink')
}

async function checkAttachment(attachment: Attachment): Promise<string | null> {
  if (!attachment.mime.startsWith('image/')) return `Attachment ${attachment.name} is not an image.`
  if (!existsSync(attachment.path) || !statSync(attachment.path).isFile()) return `Attachment file is missing: ${attachment.name}.`
  if (statSync(attachment.path).size > MAX_IMAGE_BYTES) return `Attachment ${attachment.name} is larger than 20 MB.`
  // The approval is bound to the exact bytes; refuse if the file changed afterwards (REQ-004).
  if ((await sha256OfFile(attachment.path)) !== attachment.sha256) return `Attachment ${attachment.name} changed after it was approved.`
  return null
}

/** Reads the form's visible error messages, tolerating a page that is mid-navigation. */
async function visibleErrors(page: BrowserPage, scope: string): Promise<string[]> {
  try {
    const errors = await page.read<string[] | null>(formErrorsScript(scope))
    return Array.isArray(errors) ? errors : []
  } catch (error) {
    if (error instanceof TakeoverError) throw error
    return []
  }
}

async function confirmPost(submission: Submission, timeoutMs: number, errorScope: string): Promise<PublishOutcome> {
  const { api, request, sub, identity, runtime } = submission
  const appeared = await waitForPost(submission, timeoutMs, errorScope)
  if ('outcome' in appeared) return appeared.outcome

  const wanted = `t3_${appeared.id}`
  const post = await readBack(runtime, async () => {
    const info = await api.info(wanted)
    return info.ok ? info.value.posts[0] : undefined
  })
  if (!post) return unknown(`The post page ${wanted} opened but the post could not be read back from Reddit.`)
  if (!matchesOwnPost(post, request, sub, identity)) return unknown(`Reddit shows post ${wanted} but it does not match what was sent.`)
  return { status: 'confirmed', url: post.permalink, externalId: post.fullname }
}

/** Waits until Reddit moves on to the page of the new post, or the form shows why it was not accepted. */
async function waitForPost({ page, runtime }: Submission, timeoutMs: number, errorScope: string): Promise<Appeared> {
  for (let waited = 0; waited <= timeoutMs; waited += runtime.pollMs) {
    const url = await page.url()
    const id = /\/comments\//.test(url) ? postIdFromUrl(url) : null
    if (id) return { id }
    const errors = await visibleErrors(page, errorScope)
    if (errors.length > 0) return { outcome: failed(rejection('post', errors)) }
    await runtime.sleep(runtime.pollMs)
  }
  return { outcome: unknown('The submit button was pressed but Reddit showed neither the new post nor an error.') }
}

function matchesOwnPost(post: RedditPost, request: PublishRequest, sub: string, identity: string): boolean {
  return (
    post.author.toLowerCase() === identity.toLowerCase() &&
    post.subreddit.toLowerCase() === sub.toLowerCase() &&
    sameText(post.title, request.title ?? '')
  )
}

// ───────────────────────────── Replies ─────────────────────────────

interface PostedReply {
  fullname: string | null
  permalink: string | null
}

async function sendReply(submission: Submission): Promise<PublishOutcome> {
  const { page, ticket, request } = submission
  const parent = request.parentExternalId as string // validated by validateRequest
  const postId = postIdFromUrl(request.destination) as string

  const problem = (await threadProblem(submission, parent, postId)) ?? (await openReplyForm(submission, parent, postId))
  if (problem) return failed(problem)
  await page.fill(SEL.replyText(parent), request.text, ticket)
  submission.markSubmitted()
  await page.click(SEL.replySave(parent), ticket)
  return confirmReply(submission, parent)
}

/** Current thread state (REQ-004): a locked or archived thread, or a vanished comment, is rejected up front. Returns why, or null. */
async function threadProblem({ api, sub }: Submission, parent: string, postId: string): Promise<string | null> {
  const thread = await api.thread(sub, postId)
  if (!thread.ok) return `The thread could not be checked before replying: ${thread.reason}.`
  const { post, mapped } = thread.value
  if (post.locked) return 'The thread is locked; replies are not accepted.'
  if (post.archived) return 'The thread is archived; replies are not accepted.'
  if (post.removed) return 'The post was removed.'
  if (!parent.startsWith('t1_')) return null
  // A comment behind an unexpanded stub is not known to be gone.
  const mayExist = mapped.moreIds.length > 0 || mapped.comments.some((c) => c.externalId === parent)
  return mayExist ? null : 'The comment being answered no longer exists or was removed.'
}

/** Opens the thread at the item being answered, with its reply form ready for typing. Returns why it could not, or null. */
async function openReplyForm({ page, ticket, sub }: Submission, parent: string, postId: string): Promise<string | null> {
  const commentId = parent.startsWith('t1_') ? stripPrefix(parent) : undefined
  await page.goto(oldThreadUrl(sub, postId, commentId), { timeoutMs: 30_000 })
  if (!(await page.waitForSelector(`div.thing[data-fullname="${parent}"]`, 10_000))) return 'The thread page did not show the item being answered.'
  if (commentId) await page.click(SEL.replyLink(parent), ticket)
  if (!(await page.waitForSelector(SEL.replyText(parent), 8_000))) {
    return 'The reply form did not open (the Reddit page layout may have changed, or the thread does not accept replies).'
  }
  return null
}

async function confirmReply(submission: Submission, parent: string): Promise<PublishOutcome> {
  const { api, request, identity, runtime } = submission
  const appeared = await waitForReply(submission, parent)
  if ('outcome' in appeared) return appeared.outcome

  const comment = await readBack(runtime, async () => {
    const info = await api.info(appeared.id)
    return info.ok ? info.value.comments[0] : undefined
  })
  if (!comment) return unknown(`The reply ${appeared.id} appeared on the page but could not be read back from Reddit.`)
  if (!matchesOwnComment(comment, request, identity)) return unknown(`Reddit shows comment ${appeared.id} but it does not match what was sent.`)
  return { status: 'confirmed', url: comment.permalink, externalId: comment.fullname }
}

/** Waits until the new reply is on the page, or the form shows why it was not accepted. */
async function waitForReply({ page, identity, runtime }: Submission, parent: string): Promise<Appeared> {
  for (let waited = 0; waited <= runtime.submitTimeoutMs; waited += runtime.pollMs) {
    const errors = await visibleErrors(page, `form[id^="form-${parent}"]`)
    if (errors.length > 0) return { outcome: failed(rejection('reply', errors)) }
    try {
      const found = await page.read<PostedReply | null>(postedReplyScript(parent, identity))
      if (found?.fullname) return { id: found.fullname }
    } catch (error) {
      if (error instanceof TakeoverError) throw error
    }
    await runtime.sleep(runtime.pollMs)
  }
  return { outcome: unknown('The save button was pressed but the new reply did not appear on the page.') }
}

function matchesOwnComment(comment: OwnComment, request: PublishRequest, identity: string): boolean {
  return (
    comment.author.toLowerCase() === identity.toLowerCase() &&
    comment.parentFullname === request.parentExternalId &&
    sameText(comment.body, request.text)
  )
}

// ───────────────────────────── Resolving unknown outcomes ─────────────────────────────

/** The oldest of the candidates (the first thing created after the attempt is the most likely result of it). */
function oldest<T extends { createdAt: string | null }>(items: T[]): T | undefined {
  return [...items].sort((a, b) => createdMs(a.createdAt) - createdMs(b.createdAt))[0]
}

/** A search of the account's own history for the result of a request. */
interface OwnSearch {
  page: BrowserPage
  api: RedditApi
  request: PublishRequest
  sub: string
  identity: string
  /** The earliest creation time (ms) a match may have. */
  floor: number
}

async function findOwnReply({ page, api, request, identity, floor }: OwnSearch): Promise<OwnComment | undefined> {
  const own = await api.ownComments(identity, 50)
  if (!own.ok) throw await refusalError(page, api, own, `Own comments could not be read: ${own.reason}`)
  return oldest(own.value.filter((c) => createdMs(c.createdAt) >= floor && c.parentFullname === request.parentExternalId && sameText(c.body, request.text)))
}

async function findOwnPost({ page, api, request, sub, identity, floor }: OwnSearch): Promise<RedditPost | undefined> {
  const own = await api.ownSubmitted(identity, 50)
  if (!own.ok) throw await refusalError(page, api, own, `Own posts could not be read: ${own.reason}`)
  return oldest(
    own.value.filter(
      (p) =>
        createdMs(p.createdAt) >= floor &&
        p.subreddit.toLowerCase() === sub.toLowerCase() &&
        sameText(p.title, request.title ?? '') &&
        (!request.text.trim() || sameText(p.body, request.text))
    )
  )
}

/**
 * Looks through the account's own recent posts or comments for the request. `null` means "looked and found
 * nothing"; a failure to look at all throws, so an unreadable history is never mistaken for "not published".
 *
 * A match must have been created at or after the attempt (minus a few minutes of clock skew), and must be bound to
 * the target: a reply to exactly the requested parent; a post in the requested community with the requested title.
 * Text alone never matches, so an older identical "Thanks!" cannot be mistaken for the new reply.
 */
export async function findOwnPublication(ctx: ConnectorContext, request: PublishRequest): Promise<PublishedRef | null> {
  const sub = parseSubreddit(ctx.channel.target)
  if (!sub) throw new Error(`Channel target is not a subreddit: ${ctx.channel.target}`)
  if (!isInCommunity(request.destination, sub)) {
    throw new Error(`The destination ${request.destination} is not in r/${sub}, so this channel cannot look for it.`)
  }
  const floor = earliestCreation(request)
  return ctx.session.withAgentControl(`find:${ctx.channel.id}`, async (page) => {
    await ensureRedditOrigin(page, ctx.channel.url)
    const api = new RedditApi(page)
    const identity = ctx.account.identity ?? (await api.me())
    if (!identity) throw new LoginRequiredError('the account is not signed in, so its own submissions cannot be searched.')

    const search: OwnSearch = { page, api, request, sub, identity, floor }
    const hit = request.kind === 'reply' ? await findOwnReply(search) : await findOwnPost(search)
    return hit ? { url: hit.permalink, externalId: hit.fullname } : null
  })
}
