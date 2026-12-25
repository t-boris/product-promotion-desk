// Reading a page of a site with its profile: what the assessment, the monitoring, the sending and the lookup of own content share.

import type { BrowserPage } from '../../core/ports'
import type { MetricReading } from '../../shared/types'
import { CaptchaRequiredError, LoginRequiredError } from '../errors'
import { gateProbeScript, type GateProbe } from '../page-scripts'
import { hostBelongsTo } from './glob'
import type { ItemReader, SiteProfile } from './profile'
import { elementTextScript, extractItemsScript, loginProbeScript, parseCount, type RawItem } from './reader'
import { renderTemplate, type PlaceholderValues } from './templates'

/** What the login selectors of a profile see on a page. */
export interface LoginProbe {
  loggedIn: boolean
  identity: string
  captcha: boolean
}

/** Raised when a profile no longer matches the site (container missing): the affected operation stops. */
class LayoutChanged extends Error {}

export function trustedUrl(profile: SiteProfile, url: string): boolean {
  try {
    const parsed = new URL(url)
    return (parsed.protocol === 'https:' || parsed.protocol === 'http:') && hostBelongsTo(parsed.hostname, profile.host)
  } catch {
    return false
  }
}

export function renderUrl(profile: SiteProfile, template: string, values: PlaceholderValues): string {
  const url = renderTemplate(template, values, 'url')
  if (!trustedUrl(profile, url)) throw new Error(`The address ${url} is outside the profile host ${profile.host}`)
  return url
}

/** What the profile's login probe sees on the loaded page. */
export async function probeSession(page: BrowserPage, profile: SiteProfile): Promise<LoginProbe> {
  const gate = await page.read<GateProbe>(gateProbeScript())
  const probe = await page.read<LoginProbe>(loginProbeScript(profile.login))
  return { loggedIn: probe.loggedIn, identity: probe.identity, captcha: gate.captcha || probe.captcha }
}

/** The sign-in or CAPTCHA wall that a probe of the page met, as a recognizable error, or null when there is none. */
export function wallIn(seen: LoginProbe, profile: SiteProfile): Error | null {
  if (seen.captcha) return new CaptchaRequiredError(`${profile.name} shows a human check. Complete it in the account browser, then try again.`)
  if (!seen.loggedIn) return new LoginRequiredError(`the account is not signed in on ${profile.name}. Sign in in the account browser, then try again.`)
  return null
}

export async function readItems(page: BrowserPage, profile: SiteProfile, reader: ItemReader, url: string, limit: number): Promise<RawItem[]> {
  await page.goto(url, { timeoutMs: 30_000 })
  if (!(await page.waitForSelector(reader.containerSelector, 10_000))) {
    // A missing container is either a changed layout or a wall in front of the content; the person must be told which.
    throw wallIn(await probeSession(page, profile), profile) ?? new LayoutChanged(`"${reader.containerSelector}" was not found on ${url}`)
  }
  await page.waitForSelector(reader.itemSelector, 3_000) // items may load after their container
  const items = await page.read<RawItem[] | null>(extractItemsScript(reader, limit))
  if (!Array.isArray(items)) throw new LayoutChanged(`the items on ${url} could not be extracted`)
  return items
}

export async function readMetrics(page: BrowserPage, profile: SiteProfile, url: string): Promise<MetricReading[]> {
  await page.goto(url, { timeoutMs: 30_000 })
  const out: MetricReading[] = []
  for (const metric of profile.metrics ?? []) {
    const value = parseCount(await page.read<string | null>(elementTextScript(metric.selector, metric.attr)))
    out.push({ key: metric.key, label: metric.label, value, available: value !== null })
  }
  return out
}
