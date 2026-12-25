// Sending with a site profile: the checks before anything is typed, the declared steps, and how the result is recognized.

import { SessionChangedError, TakeoverError, type BrowserPage, type ConnectorContext, type PublishOutcome, type PublishRequest, type SendTicket } from '../../core/ports'
import { comparableText, errorMessage } from '../text'
import { addressOf } from './address'
import { matchGlob } from './glob'
import type { PublishFlow, SiteProfile, Step, Verify } from './profile'
import { probeSession, renderUrl, trustedUrl, wallIn } from './profile-page'
import { pageTextScript, visibleTextScript } from './reader'
import { renderTemplate, type PlaceholderValues } from './templates'

/** One authorized send: what is published, with which steps and under which ticket. */
export interface ProfileSend {
  profile: SiteProfile
  flow: PublishFlow
  values: PlaceholderValues
  ticket: SendTicket
  /** The account's confirmed identity, which the page must prove. */
  identity: string | null
}

export interface ResultWait {
  sleep: (ms: number) => Promise<void>
  pollMs: number
  verifyTimeoutMs: number
}

export const failed = (error: string): PublishOutcome => ({ status: 'failed', error })

/** Why this request cannot be sent with the profile at all, or null when it can. */
export function requestProblem(profile: SiteProfile, request: PublishRequest): string | null {
  if (request.attachments.length > 0) return 'Attachments are not supported by site profiles.'
  if (!trustedUrl(profile, request.destination)) return `The destination is outside the profile host ${profile.host}.`
  const hasText = request.text.trim() !== ''
  if (request.kind === 'post' && !request.title?.trim() && !hasText && !request.link) return 'Nothing to publish.'
  if (request.kind === 'reply' && !hasText) return 'The reply text is empty.'
  return null
}

export function publishValues(ctx: ConnectorContext, request: PublishRequest): PlaceholderValues {
  return {
    text: request.text,
    title: request.title ?? '',
    link: request.link ?? '',
    parentId: request.parentExternalId ?? '',
    destination: request.destination,
    channelUrl: ctx.channel.url,
    target: addressOf(ctx.channel.url),
    identity: ctx.account.identity ?? ''
  }
}

export async function publishOnPage(page: BrowserPage, destination: string, send: ProfileSend, wait: ResultWait): Promise<PublishOutcome> {
  const { steps } = send.flow
  let submitted = false
  try {
    // Read-only: confirm the session and who is signed in before anything is typed or clicked.
    await page.goto(destination, { timeoutMs: 30_000 })
    const problem = await sessionProblem(page, send.profile, send.identity)
    if (problem) return failed(problem)
    const lastClick = steps.map((s) => s.type).lastIndexOf('click')
    for (const [index, step] of steps.entries()) {
      if (index === lastClick) submitted = true
      await runStep(page, step, send)
    }
    return await verifyResult(page, send, wait)
  } catch (error) {
    // The session refused a write before it reached the page: the owner used a sign-in or sign-out page of the account meanwhile (DEC-038). Nothing was pressed by this write, so nothing was submitted, even when it was the submit click.
    if (error instanceof SessionChangedError) return failed(error.message)
    // After the submit click an exception proves nothing about whether the site accepted the content.
    if (submitted) return { status: 'unknown', error: `The submission was made but its result could not be confirmed: ${errorMessage(error)}` }
    return failed(error instanceof TakeoverError ? 'The user took control of the browser before anything was submitted.' : errorMessage(error))
  }
}

/**
 * Why sending as this account must not start (a message ready to show, recognizable by `authIssueOf` when it is a
 * sign-in or CAPTCHA problem), or null when the right account is signed in. When the account has a confirmed
 * identity, the page must prove it: a site whose signed-in name cannot be read cannot be trusted with a send.
 */
async function sessionProblem(page: BrowserPage, profile: SiteProfile, expected: string | null): Promise<string | null> {
  const seen = await probeSession(page, profile)
  const wall = wallIn(seen, profile)
  if (wall) return wall.message
  if (!expected) return null
  const actual = comparableText(seen.identity)
  if (!profile.login.identitySelector || !actual) {
    return `The site does not show who is signed in, so the account ${expected} cannot be confirmed before sending. Nothing was sent.`
  }
  if (actual.toLowerCase() !== comparableText(expected).toLowerCase()) {
    return `Signed in as ${seen.identity.trim()}, not the configured account ${expected}. Nothing was sent.`
  }
  return null
}

async function runStep(page: BrowserPage, step: Step, { profile, values, ticket }: ProfileSend): Promise<void> {
  switch (step.type) {
    case 'goto':
      return page.goto(renderUrl(profile, step.url, values), { timeoutMs: 30_000 })
    case 'waitFor': {
      const selector = renderTemplate(step.selector, values, 'selector')
      if (!(await page.waitForSelector(selector, step.timeoutMs ?? 8_000))) throw new Error(`The element "${selector}" did not appear (the site layout may have changed).`)
      return
    }
    case 'fill':
      return page.fill(renderTemplate(step.selector, values, 'selector'), renderTemplate(step.value, values, 'value'), ticket)
    case 'click':
      return page.click(renderTemplate(step.selector, values, 'selector'), ticket)
  }
}

/** Every verification condition the profile declares must hold; a rejection message turns the result into 'failed'. */
async function verifyResult(page: BrowserPage, { flow, values }: ProfileSend, wait: ResultWait): Promise<PublishOutcome> {
  const { verify } = flow
  const needle = verify.textIncludes ? renderTemplate(verify.textIncludes, values, 'value').slice(0, 200) : null
  for (let waited = 0; waited <= wait.verifyTimeoutMs; waited += wait.pollMs) {
    const outcome = await lookForResult(page, verify, needle)
    if (outcome) return outcome
    await wait.sleep(wait.pollMs)
  }
  return { status: 'unknown', error: 'The submit button was pressed but the result page described by the profile was not recognized.' }
}

/** One look at the page after the submit click: rejected, confirmed, or null when neither can be said yet. */
async function lookForResult(page: BrowserPage, verify: Verify, needle: string | null): Promise<PublishOutcome | null> {
  const url = await page.url()
  const errors = verify.errorSelector ? await rejectionTexts(page, verify.errorSelector) : []
  if (errors.length > 0) return failed(`The site rejected the submission: ${errors.join('; ')}`)
  const captures: Record<string, string> | null = verify.urlGlob ? matchGlob(verify.urlGlob, url) : {}
  const selectorOk = verify.selector ? Boolean(await page.waitForSelector(verify.selector, 200)) : true
  const textOk = needle ? await pageShows(page, needle) : true
  return captures && selectorOk && textOk ? { status: 'confirmed', url, externalId: captures.id ?? url } : null
}

async function rejectionTexts(page: BrowserPage, errorSelector: string): Promise<string[]> {
  const errors = await page.read<string[] | null>(visibleTextScript(errorSelector))
  return Array.isArray(errors) ? errors : []
}

async function pageShows(page: BrowserPage, needle: string): Promise<boolean> {
  return (await page.read<string>(pageTextScript())).replace(/\s+/g, ' ').includes(needle.replace(/\s+/g, ' '))
}
