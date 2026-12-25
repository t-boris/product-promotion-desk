// The check of what the page returned (see snapshot.ts). The page is untrusted: every field is clamped to its limit and anything odd is dropped.

import {
  MAX_ACCEPT,
  MAX_ALERTS,
  MAX_HREF,
  MAX_NAME,
  MAX_NEAR,
  MAX_OPTIONS,
  MAX_PICTURES,
  MAX_PICTURE_ALT,
  MAX_PICTURE_URL,
  MAX_POST_TEXT,
  MAX_STATS,
  MAX_TEXT,
  MAX_VALUE,
  SNAPSHOT_MAX_ELEMENTS,
  STAT_MAX,
  type PageSnapshot,
  type SnapshotElement,
  type SnapshotPicture,
  type SnapshotPost,
  type SnapshotStat
} from './snapshot-model'

type Fields = Record<string, unknown>

const str = (value: unknown, max: number): string => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '')

/** The fields of an object the page returned; null for anything else. */
const fieldsOf = (raw: unknown): Fields | null => (typeof raw === 'object' && raw !== null ? (raw as Fields) : null)

/** A text the page gave that says something. */
const says = (value: unknown): value is string => typeof value === 'string' && value.trim() !== ''

const isHttpsAddress = (value: unknown): value is string => typeof value === 'string' && /^https:\/\//i.test(value) && value.length <= MAX_HREF

/** Where the screen is on the page, when the page said it in numbers. */
function scrollOf(raw: unknown): { scroll?: { top: number; max: number } } {
  const scroll = scrollPlace(raw)
  return scroll ? { scroll } : {}
}

function scrollPlace(raw: unknown): { top: number; max: number } | null {
  const place = fieldsOf(raw)
  if (!place) return null
  const { top, max } = place
  if (typeof top !== 'number' || typeof max !== 'number' || !Number.isFinite(top) || !Number.isFinite(max) || top < 0 || max < 0) return null
  return { top: Math.round(top), max: Math.round(max) }
}

/** Checks the shape of what the page returned: it is untrusted, so every field is clamped and anything odd is dropped. */
export function parseSnapshot(raw: unknown): PageSnapshot | null {
  const page = fieldsOf(raw)
  if (!page || !Array.isArray(page.elements)) return null
  const elements = page.elements.slice(0, SNAPSHOT_MAX_ELEMENTS).map(elementOf).filter((e) => e !== null)
  const pictures = picturesOf(page.pictures)
  const stats = statsOf(page.stats)
  const post = postOf(page.post)
  const box = scrollPlace(page.box)
  return {
    url: str(page.url, 300),
    title: str(page.title, 120),
    text: str(page.text, MAX_TEXT),
    alerts: textsOf(page.alerts, MAX_ALERTS, 200),
    humanCheck: str(page.humanCheck, 120),
    elements,
    ...(pictures.length > 0 ? { pictures } : {}),
    ...(stats.length > 0 ? { stats } : {}),
    ...(post ? { post } : {}),
    ...scrollOf(page.scroll),
    ...(box ? { box } : {})
  }
}

/** The first `count` texts of a list, each cut to `max`; the empty ones are dropped. */
function textsOf(raw: unknown, count: number, max: number): string[] {
  if (!Array.isArray(raw)) return []
  return raw.slice(0, count).map((t) => str(t, max)).filter((t) => t !== '')
}

/** One element of the page, checked; null when it has no label of ours or no role. */
function elementOf(entry: unknown): SnapshotElement | null {
  const e = fieldsOf(entry)
  if (!e || typeof e.ref !== 'string' || !/^e\d{1,4}$/.test(e.ref) || typeof e.role !== 'string') return null
  const element: SnapshotElement = { ref: e.ref, role: str(e.role, 30), name: str(e.name, MAX_NAME) }
  addFieldState(element, e)
  addWhatPressingDoes(element, e)
  addPlace(element, e)
  if (element.role === 'input:file') addWhatItTakes(element, e)
  if (e.offscreen === true) element.offscreen = true
  return element
}

/** What a field holds (never a password) and the state it is in. */
function addFieldState(element: SnapshotElement, e: Fields): void {
  if (typeof e.value === 'string' && element.role !== 'input:password') element.value = str(e.value, MAX_VALUE)
  if (typeof e.checked === 'boolean') element.checked = e.checked
  if (e.disabled === true) element.disabled = true
  if (e.required === true) element.required = true
  if (Array.isArray(e.options)) element.options = textsOf(e.options, MAX_OPTIONS, 40)
}

/** Where a link goes, and whether pressing the element submits its form. */
function addWhatPressingDoes(element: SnapshotElement, e: Fields): void {
  if (typeof e.to === 'string') element.to = str(e.to, 40)
  if (typeof e.href === 'string' && e.href.length <= MAX_HREF) element.href = e.href.trim()
  if (e.submits === true) element.submits = true
}

/** The form and the thing the element is in, and what the page says around it. */
function addPlace(element: SnapshotElement, e: Fields): void {
  if (typeof e.form === 'number' && Number.isInteger(e.form) && e.form >= 1 && e.form <= 999) element.form = e.form
  if (typeof e.parent === 'string' && /^t\d_[a-z0-9]{1,13}$/.test(e.parent)) element.parent = e.parent
  if (says(e.near)) element.near = str(e.near, MAX_NEAR)
}

/** The kinds of file a file input takes, and whether it takes several. */
function addWhatItTakes(element: SnapshotElement, e: Fields): void {
  if (says(e.accepts)) element.accepts = str(e.accepts, MAX_ACCEPT)
  if (typeof e.several === 'boolean') element.several = e.several
}

/** The text of the post a page is about, checked: an https address of the page and a text, cut to `MAX_POST_TEXT`. The page is untrusted, so anything odd is dropped. */
function postOf(raw: unknown): SnapshotPost | undefined {
  const p = fieldsOf(raw)
  if (!p || !isHttpsAddress(p.href) || typeof p.text !== 'string') return undefined
  return { href: p.href, text: p.text.slice(0, MAX_POST_TEXT) }
}

/** The numbers a post shows, checked: an https address, whole numbers within reason. The page is untrusted, so anything odd is dropped, and a post with no usable number is not listed. */
function statsOf(raw: unknown): SnapshotStat[] {
  if (!Array.isArray(raw)) return []
  return raw.slice(0, MAX_STATS).map(statOf).filter((s) => s !== null)
}

function statOf(entry: unknown): SnapshotStat | null {
  const e = fieldsOf(entry)
  if (!e || !isHttpsAddress(e.href)) return null
  const replies = countOf(e.replies)
  const score = countOf(e.score)
  if (replies === null && score === null) return null
  return { href: e.href, replies, score }
}

/** A whole number within reason. */
function countOf(value: unknown): number | null {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= STAT_MAX ? value : null
}

/** The pictures the page listed, checked: an https address of a sane length, a size, at most `MAX_PICTURES`. The page is untrusted, so anything odd is dropped. */
function picturesOf(raw: unknown): SnapshotPicture[] {
  if (!Array.isArray(raw)) return []
  const pictures: SnapshotPicture[] = []
  for (const entry of raw) {
    if (pictures.length >= MAX_PICTURES) break
    const picture = pictureOf(entry)
    if (picture) pictures.push(picture)
  }
  return pictures
}

function pictureOf(entry: unknown): SnapshotPicture | null {
  const p = fieldsOf(entry)
  if (!p || typeof p.src !== 'string' || !p.src.startsWith('https://') || p.src.length > MAX_PICTURE_URL || /\s/.test(p.src)) return null
  return { src: p.src, alt: str(p.alt, MAX_PICTURE_ALT), width: sizeOf(p.width), height: sizeOf(p.height), ...(p.offscreen === true ? { offscreen: true } : {}) }
}

/** A side of a picture in whole points; 0 when the page did not say it in a number. */
function sizeOf(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.round(value)) : 0
}
