// Profile-free browser verification for standalone posts on social platforms without a CSS site profile
// (personal Facebook profiles/groups, personal Instagram profiles, browser Threads/X/LinkedIn).
// Strictly read-only: never reads form `.value`, never writes or clicks, and requires both distinctive post text
// and freshness (rejecting older posts) before confirming a publication.

import { createHash } from 'node:crypto'
import type { PublishRequest, PublishedRef } from '../../core/ports'

/** Platforms whose browser channels can verify newly published standalone posts by reading the destination page. */
export const BROWSER_VERIFY_PLATFORMS = new Set(['facebook', 'instagram', 'threads', 'x', 'linkedin'])

export interface BrowserPostHit {
  index: number
  matchedNeedle: string
  isoTimes: string[]
  timeLabels: string[]
  permalink: string | null
}

export interface BrowserFeedProbe {
  bodyLength: number
  articleCount: number
  hits: BrowserPostHit[]
}

export interface InstagramProfileLinksProbe {
  bodyLength: number
  links: { url: string; pinned: boolean }[]
}

export interface InstagramPostProbe {
  bodyLength: number
  matchedNeedle: string | null
  isoTimes: string[]
  timeLabels: string[]
}

/** Normalizes text for substring comparison across social platforms that fold whitespace, strip markdown, or replace quotes. */
export function normalizeVerifyText(raw: string): string {
  return raw
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/[*_`~#>]+/g, ' ')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
}

/**
 * Extracts up to 3 distinctive normalized substrings from the approved post so we can recognize it even when
 * Facebook/Instagram collapses long captions behind "… See more" or strips trailing links.
 * Returns empty array when the post has no distinctive text (>= 12 chars).
 */
export function postNeedles(request: Pick<PublishRequest, 'title' | 'text'>): string[] {
  const needles: string[] = []
  const add = (candidate: string): void => {
    const clean = normalizeVerifyText(candidate)
    if (clean.length < 12) return
    const clipped = clean.length > 72 ? clean.slice(0, 72).trimEnd() : clean
    if (clipped.length >= 12 && !needles.includes(clipped)) needles.push(clipped)
  }

  const lines = request.text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0)

  // Prefer the opening paragraph/line and a shorter 48-char prefix so truncation after "See more" still matches.
  const whole = normalizeVerifyText(request.text)
  if (whole.length >= 12) {
    add(whole.slice(0, 64))
    if (whole.length > 44) add(whole.slice(0, 44))
  }
  for (const line of lines) {
    if (needles.length >= 4) break
    add(line)
  }
  if (request.title && needles.length < 4) add(request.title)
  return needles.slice(0, 4)
}

/** Parses relative age strings shown on social post headers ("Just now", "2m", "15 mins", "1h", "Yesterday", "3d") into seconds. */
export function parseRelativeAgeSeconds(text: string): number | null {
  const s = text.toLowerCase().replace(/\s+/g, ' ').trim()
  if (!s) return null
  if (/\b(just now|a few seconds ago|seconds? ago|moment ago)\b/.test(s) || /^now$/.test(s)) return 15
  const sec = /\b(\d{1,3})\s*s(?:ec(?:ond)?s?)?(?:\s+ago)?\b/.exec(s)
  if (sec) return Number(sec[1])
  const min = /\b(\d{1,3})\s*(?:m|min|mins|minute|minutes)(?:\s+ago)?\b/.exec(s)
  if (min) return Number(min[1]) * 60
  const hr = /\b(\d{1,2})\s*(?:h|hr|hrs|hour|hours)(?:\s+ago)?\b/.exec(s)
  if (hr) return Number(hr[1]) * 3600
  if (/\byesterday\b/.test(s)) return 24 * 3600
  const day = /\b(\d{1,3})\s*(?:d|day|days)(?:\s+ago)?\b/.exec(s)
  if (day) return Number(day[1]) * 24 * 3600
  const week = /\b(\d{1,3})\s*(?:w|wk|wks|week|weeks)(?:\s+ago)?\b/.exec(s)
  if (week) return Number(week[1]) * 7 * 24 * 3600
  const year = /\b(\d{1,2})\s*(?:y|yr|yrs|year|years)(?:\s+ago)?\b/.exec(s)
  if (year) return Number(year[1]) * 365 * 24 * 3600
  return null
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']

/** True when a timestamp label explicitly names an older calendar date (e.g. "Yesterday", "2d", "Nov 20", "20 November at 14:00", or a past year). */
export function hasOlderDateMarker(labels: readonly string[], now: Date): boolean {
  const todayMonth = MONTHS[now.getMonth()]
  const todayDay = now.getDate()
  const thisYear = now.getFullYear()
  for (const raw of labels) {
    const s = raw.toLowerCase().replace(/\s+/g, ' ').trim()
    if (!s || s.length > 60) continue
    if (/\byesterday\b/.test(s)) return true
    if (/^(?:about\s+)?\d{1,3}\s*(?:d|day|days|w|wk|wks|week|weeks|mo|month|months|y|yr|yrs|year|years)(?:\s+ago)?\b/.test(s)) return true
    const yearMatch = /\b(20\d{2})\b/.exec(s)
    if (yearMatch && Number(yearMatch[1]) < thisYear) return true
    const mdy = /^(?:[a-z]+,\s*)?(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})\b/.exec(s)
    const dmy = /^(?:[a-z]+,\s*)?(\d{1,2})\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\b/.exec(s)
    const mon = mdy ? mdy[1]!.slice(0, 3) : dmy ? dmy[2]!.slice(0, 3) : null
    const day = mdy ? Number(mdy[2]) : dmy ? Number(dmy[1]) : null
    if (mon !== null && day !== null) {
      // Allow today and ±1 day for UTC/timezone boundary; anything further back is definitively older.
      if (mon !== todayMonth || Math.abs(day - todayDay) > 1) return true
    }
  }
  return false
}

/** Parses ISO strings or Unix seconds (`data-utime`) into epoch milliseconds. */
export function parseExactTimestampMs(raw: string): number | null {
  const trimmed = raw.trim()
  if (!trimmed) return null
  if (/^\d{9,11}$/.test(trimmed)) return Number(trimmed) * 1000
  if (/^\d{12,14}$/.test(trimmed)) return Number(trimmed)
  const ms = Date.parse(trimmed)
  return Number.isNaN(ms) ? null : ms
}

/**
 * Parses platform date-and-time header labels (e.g. Facebook's "November 29 at 2:24 AM",
 * "29 November at 14:24", "Nov 29, 2026 at 2:24 AM", or "Today at 2:24 AM") into local epoch ms.
 */
export function parseLabelTimestampMs(raw: string, now: Date): number | null {
  const s = raw.toLowerCase().replace(/\s+/g, ' ').trim()
  if (!s || s.length > 60) return null

  const to24h = (hour: number, ampm?: string): number | null => {
    if (!ampm) return hour >= 0 && hour <= 23 ? hour : null
    if (hour < 1 || hour > 12) return null
    if (ampm === 'am') return hour === 12 ? 0 : hour
    return hour === 12 ? 12 : hour + 12
  }

  const todayOrYesterday = /^(today|yesterday)\s+at\s+(\d{1,2}):(\d{2})(?:\s*(am|pm))?\b/.exec(s)
  if (todayOrYesterday) {
    const h = to24h(Number(todayOrYesterday[2]), todayOrYesterday[4])
    const min = Number(todayOrYesterday[3])
    if (h === null || min > 59) return null
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (todayOrYesterday[1] === 'yesterday' ? 1 : 0), h, min, 0, 0)
    return d.getTime()
  }

  const mdy = /^(?:[a-z]+,\s*)?(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})(?:,?\s*(20\d{2}))?\s+at\s+(\d{1,2}):(\d{2})(?:\s*(am|pm))?\b/.exec(s)
  const dmy = /^(?:[a-z]+,\s*)?(\d{1,2})\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?(?:,?\s*(20\d{2}))?\s+at\s+(\d{1,2}):(\d{2})(?:\s*(am|pm))?\b/.exec(s)
  const match = mdy ?? dmy
  if (!match) return null
  const monIndex = MONTHS.indexOf((mdy ? match[1]! : match[2]!).slice(0, 3))
  const day = Number(mdy ? match[2] : match[1])
  const explicitYear = match[3] ? Number(match[3]) : null
  const h = to24h(Number(match[4]), match[6])
  const min = Number(match[5])
  if (monIndex < 0 || day < 1 || day > 31 || h === null || min > 59) return null

  const year = explicitYear ?? now.getFullYear()
  const candidate = new Date(year, monIndex, day, h, min, 0, 0)
  // If no year was written and the date looks > 2 days in the future (e.g. Dec 30 read on Jan 1), it belongs to the previous year.
  if (explicitYear === null && candidate.getTime() - now.getTime() > 2 * 86_400_000) {
    return new Date(year - 1, monIndex, day, h, min, 0, 0).getTime()
  }
  return candidate.getTime()
}

function cleanPermalink(raw: string | null, baseHost: string): string | null {
  if (!raw) return null
  try {
    const url = new URL(raw)
    if (url.protocol !== 'https:') return null
    const host = url.hostname.replace(/^www\./, '').toLowerCase()
    const base = baseHost.replace(/^www\./, '').toLowerCase()
    if (host !== base && !host.endsWith(`.${base}`)) return null
    for (const key of [...url.searchParams.keys()]) {
      if (!/^(story_fbid|fbid|id|v|set)$/i.test(key)) url.searchParams.delete(key)
    }
    url.hash = ''
    return url.href
  } catch {
    return null
  }
}

/**
 * Evaluates candidate post hits from a browser profile/feed page against `floorMs` (earliest valid creation time).
 * Rejects any hit with an explicit timestamp older than `floorMs`; accepts fresh timestamped matches, or
 * top-3 exact text matches with no older-date marker when the platform obfuscated its relative time (Facebook) within 30 minutes.
 */
export function pickFreshBrowserPost(
  hits: readonly BrowserPostHit[],
  floorMs: number,
  nowMs: number,
  destination: string,
  baseHost: string
): PublishedRef | null {
  const elapsedSec = Math.max(0, Math.ceil((nowMs - floorMs) / 1000))
  // Generous 5-minute grace for rounded platform labels ("1m", "2m", clock skew).
  const maxAgeSec = Math.max(300, elapsedSec + 300)
  const now = new Date(nowMs)

  for (const hit of hits) {
    // 1) Exact timestamps (<time datetime>, data-utime) are authoritative when present.
    // Use the earliest timestamp so newer comments under an old post can never make the post look fresh.
    const exactMs = hit.isoTimes.map(parseExactTimestampMs).filter((ms): ms is number => ms !== null)
    if (exactMs.length > 0) {
      if (Math.min(...exactMs) < floorMs) continue
      const url = cleanPermalink(hit.permalink, baseHost) ?? destination
      const externalId = cleanPermalink(hit.permalink, baseHost) ?? fallbackExternalId(baseHost, destination, hit.matchedNeedle)
      return { url, externalId }
    }

    // 2) Full date+time labels ("November 29 at 2:24 AM", "Today at 2:24 AM") are also authoritative.
    const labelMs = hit.timeLabels.map((lbl) => parseLabelTimestampMs(lbl, now)).filter((ms): ms is number => ms !== null)
    if (labelMs.length > 0) {
      if (Math.min(...labelMs) < floorMs) continue
      const url = cleanPermalink(hit.permalink, baseHost) ?? destination
      const externalId = cleanPermalink(hit.permalink, baseHost) ?? fallbackExternalId(baseHost, destination, hit.matchedNeedle)
      return { url, externalId }
    }

    // 3) Relative timestamps ("Just now", "2m", "1h", "Yesterday", "3d").
    const ages = hit.timeLabels.map(parseRelativeAgeSeconds).filter((sec): sec is number => sec !== null)
    if (ages.length > 0) {
      const freshest = Math.min(...ages)
      if (freshest > maxAgeSec) continue
      const url = cleanPermalink(hit.permalink, baseHost) ?? destination
      const externalId = cleanPermalink(hit.permalink, baseHost) ?? fallbackExternalId(baseHost, destination, hit.matchedNeedle)
      return { url, externalId }
    }

    // 4) Obfuscated timestamps (common on desktop Facebook): allow ONLY a distinctive text match near the very top
    //    with zero older-date markers and within 30 minutes of the send attempt.
    if (hit.index < 3 && hit.matchedNeedle.length >= 12 && nowMs - floorMs <= 30 * 60_000 && !hasOlderDateMarker(hit.timeLabels, now)) {
      const url = cleanPermalink(hit.permalink, baseHost) ?? destination
      const externalId = cleanPermalink(hit.permalink, baseHost) ?? fallbackExternalId(baseHost, destination, hit.matchedNeedle)
      return { url, externalId }
    }
  }
  return null
}

function fallbackExternalId(host: string, destination: string, needle: string): string {
  const hash = createHash('sha256').update(`${destination}|${needle}`).digest('hex').slice(0, 16)
  return `browser:${host.replace(/^www\./, '').toLowerCase()}:${hash}`
}

/**
 * Read-only script that scans visible feed posts on Facebook / Threads / X / LinkedIn for any needle in `needles`.
 * Never reads form `.value`.
 */
export function browserFeedVerifyScript(needles: string[]): string {
  return `(() => {
  /* browser-feed-verify */
  const needles = ${JSON.stringify(needles)};
  const norm = (s) => String(s || '')
    .replace(/https?:\\/\\/\\S+/gi, ' ')
    .replace(/[*_\`~#>]+/g, ' ')
    .replace(/[\\u2018\\u2019]/g, "'")
    .replace(/[\\u201c\\u201d]/g, '"')
    .replace(/[\\u2013\\u2014]/g, '-')
    .replace(/\\s+/g, ' ')
    .trim()
    .toLowerCase();
  const shown = (el) => {
    const r = el.getBoundingClientRect();
    if (r.width < 20 || r.height < 20) return false;
    for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
      const s = getComputedStyle(n);
      if (s.display === 'none' || s.visibility === 'hidden' || s.opacity === '0') return false;
    }
    return true;
  };
  const bodyText = document.body ? (document.body.innerText || '') : '';
  const rawNodes = [...document.querySelectorAll('[role=article], article, [aria-posinset]')].filter((el) => shown(el) && !el.closest('[role="dialog"]'));
  // Keep top-level articles only (skip nested comment articles inside a post unless no top-level match).
  const articles = rawNodes.filter((el) => !rawNodes.some((other) => other !== el && other.contains(el))).slice(0, 12);
  const hits = [];
  for (let i = 0; i < articles.length; i++) {
    const art = articles[i];
    const text = norm(art.innerText || '');
    const matchedNeedle = needles.find((n) => text.includes(n)) || null;
    if (!matchedNeedle) continue;
    const isoTimes = [];
    for (const t of art.querySelectorAll('time[datetime], abbr[data-utime]')) {
      const owner = t.closest('[role=article], article, [aria-posinset]');
      if (owner && owner !== art) continue;
      const v = t.getAttribute('datetime') || t.getAttribute('data-utime') || '';
      if (v) isoTimes.push(v);
    }
    const timeLabels = [];
    const seen = new Set();
    const pushLabel = (v) => {
      const c = String(v || '').replace(/\\s+/g, ' ').trim();
      if (!c || c.length > 80 || seen.has(c)) return;
      seen.add(c);
      timeLabels.push(c);
    };
    const looksLikeTime = (c) => /^(?:just now|now|today\\s+at\\s+\\d{1,2}:\\d{2}|yesterday|a few seconds ago|seconds? ago|\\d{1,3}\\s*(?:s|sec|secs|second|seconds|m|min|mins|minute|minutes|h|hr|hrs|hour|hours|d|day|days|w|wk|wks|week|weeks|mo|month|months|y|yr|yrs|year|years)(?:\\s+ago)?|(?:[a-z]+,\\s*)?(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\\.?\\s+\\d{1,2}\\b|(?:[a-z]+,\\s*)?\\d{1,2}\\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\\.?\\b)/i.test(c);
    for (const el of art.querySelectorAll('a[aria-label], abbr[aria-label], span[aria-label], time')) {
      if (timeLabels.length >= 12) break;
      const lbl = (el.getAttribute('aria-label') || el.innerText || '').replace(/\\s+/g, ' ').trim();
      if (el.tagName.toLowerCase() === 'time' || looksLikeTime(lbl)) pushLabel(lbl);
    }
    const headerLines = String(art.innerText || '').split(/\\r?\\n/).slice(0, 6);
    for (const line of headerLines) {
      const c = line.replace(/\\s+/g, ' ').trim();
      if (c.length <= 40 && looksLikeTime(c)) pushLabel(c);
    }
    let permalink = null;
    for (const a of art.querySelectorAll('a[href]')) {
      const href = a.getAttribute('href') || '';
      if (/(\\/posts\\/|\\/permalink\\/|\\/permalink\\.php|story_fbid=|\\/photo\\b|\\/videos\\/|\\/p\\/|\\/reel\\/|\\/status\\/|\\/post\\/|\\/feed\\/update\\/)/i.test(href)) {
        try { permalink = new URL(href, location.href).href; break; } catch (e) {}
      }
    }
    hits.push({ index: i, matchedNeedle, isoTimes, timeLabels, permalink });
  }
  return { bodyLength: bodyText.length, articleCount: articles.length, hits };
})()`
}

/** Read-only script that lists the newest post links on an Instagram profile grid (non-pinned posts first). */
export function instagramProfileLinksScript(): string {
  return `(() => {
  /* ig-profile-links */
  const bodyLength = (document.body ? (document.body.innerText || '') : '').length;
  const seen = new Set();
  const links = [];
  const root = document.querySelector('main') || document;
  for (const a of root.querySelectorAll('a[href*="/p/"], a[href*="/reel/"]')) {
    let url = '';
    try {
      const u = new URL(a.getAttribute('href') || '', location.href);
      u.search = '';
      u.hash = '';
      url = u.href;
    } catch (e) { continue; }
    if (!url || seen.has(url)) continue;
    seen.add(url);
    const pinned = Boolean(a.querySelector('svg[aria-label*="Pinned" i], svg[aria-label*="Pin" i]'));
    links.push({ url, pinned });
    if (links.length >= 6) break;
  }
  links.sort((a, b) => Number(a.pinned) - Number(b.pinned));
  return { bodyLength, links: links.slice(0, 4) };
})()`
}

/** Read-only script that checks an Instagram post permalink page for caption match and exact `<time datetime>`. */
export function instagramPostVerifyScript(needles: string[]): string {
  return `(() => {
  /* ig-post-verify */
  const needles = ${JSON.stringify(needles)};
  const norm = (s) => String(s || '')
    .replace(/https?:\\/\\/\\S+/gi, ' ')
    .replace(/[*_\`~#>]+/g, ' ')
    .replace(/[\\u2018\\u2019]/g, "'")
    .replace(/[\\u201c\\u201d]/g, '"')
    .replace(/[\\u2013\\u2014]/g, '-')
    .replace(/\\s+/g, ' ')
    .trim()
    .toLowerCase();
  const root = document.querySelector('main') || document.querySelector('article') || document.body;
  const rawText = root ? (root.innerText || '') : '';
  const text = norm(rawText);
  const matchedNeedle = needles.find((n) => text.includes(n)) || null;
  const isoTimes = [];
  const timeLabels = [];
  for (const t of (root || document).querySelectorAll('time')) {
    const dt = t.getAttribute('datetime') || '';
    if (dt) isoTimes.push(dt);
    const lbl = (t.getAttribute('title') || t.innerText || '').trim();
    if (lbl) timeLabels.push(lbl);
  }
  return { bodyLength: rawText.length, matchedNeedle, isoTimes, timeLabels };
})()`
}
