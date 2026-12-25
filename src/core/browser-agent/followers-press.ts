// The one press a reading of people makes, and the application makes it, not the AI. Instagram opens the list of the people who follow a profile
// only by a press on the count of followers in the profile's header: the link has no address, and the address /<name>/followers/ shows the profile
// alone (both seen on the real site). The owner allowed that one press (2026-12-03), for Instagram, for followers, on the owner's own profile.
//
// What is held here:
//  - the press is made only on the profile whose address names the account's own handle, and only while no dialog is open already;
//  - what is pressed is found by the page's structure and never by the AI: the model has no tool for it and names nothing;
//  - it is made once: when the control is not found, or no list opened after it, nothing else is pressed and nothing is tried again;
//  - the list counts as opened only when the application itself sees a dialog, or the address of the list, after the press.
import type { BrowserPage } from '../ports'

/** What the owner is told when the press did not lead to the list. */
export const FOLLOWERS_NOT_OPENED = 'The followers list did not open on Instagram.'

/** The platforms whose list of followers the application opens by this press. Exactly the one the owner allowed. */
export const FOLLOWERS_OPENED_BY_PRESS: ReadonlySet<string> = new Set(['instagram'])

/**
 * How the control was told: `address`, a link of the header that leads to /<handle>/followers/; `place`, the second of the three counts of the
 * header (posts, followers, following), which holds in every language; `words`, a header control that reads "1,234 followers" (English only).
 */
export type FollowersControlBy = 'address' | 'place' | 'words'

export type FollowersPressOutcome =
  | { opened: true; by: FollowersControlBy }
  /**
   * `not_own_profile`: the page is not the profile of the account's own handle. `dialog_in_the_way`: something is open over the profile already.
   * `no_control`: the header shows no control that can be told to be the followers count. `not_opened`: the press was made and no list was seen.
   */
  | { opened: false; reason: 'not_own_profile' | 'dialog_in_the_way' | 'no_control' | 'not_opened' }

/** Why the list did not open, in plain words for the application's log. */
export const FOLLOWERS_PRESS_REASON: Record<Exclude<FollowersPressOutcome, { opened: true }>['reason'], string> = {
  not_own_profile: 'the page that opened is not the profile of the account\'s own name, so nothing was pressed',
  dialog_in_the_way: 'something was open over the profile already, so nothing was pressed',
  no_control: 'the count of followers was not found in the header of the profile, so nothing was pressed',
  not_opened: 'the count of followers was pressed once and no list opened'
}

interface Found {
  ok: boolean
  reason?: 'not_own_profile' | 'dialog_in_the_way' | 'no_control'
  ref?: string
  by?: FollowersControlBy
}

const DIALOGS = '[role=dialog],[aria-modal=true],dialog[open]'
/** How long the header of a profile is waited for after the page opened, and the list after the press: a few looks, half a second apart. */
const LOOKS = 8
const LOOK_GAP_MS = 500

/**
 * Finds the count of followers in the header of the account's own profile and labels it like a snapshot element, so that the browser's own mouse
 * can press it. It presses nothing itself. The control is told by structure before words, because Instagram writes the word in the account's
 * language: a link to /<handle>/followers/; else the second of exactly three counts in a list of the header; else the English "N followers".
 * A control that carries an address to anywhere else is never taken, and two candidates are nobody: the application does not guess.
 */
export function followersControlScript(handle: string): string {
  return `(() => {
  /* followers-control */
  const handle = ${JSON.stringify(handle.toLowerCase())};
  const path = (p) => p.toLowerCase().replace(/\\/+$/, '');
  if (path(location.pathname) !== '/' + handle) return { ok: false, reason: 'not_own_profile' };
  const shown = (el) => { const r = el.getBoundingClientRect(); return r.width > 1 && r.height > 1; };
  if ([...document.querySelectorAll(${JSON.stringify(DIALOGS)})].some(shown)) return { ok: false, reason: 'dialog_in_the_way' };
  let headers = [...document.querySelectorAll('main header')].filter(shown);
  if (headers.length === 0) headers = [...document.querySelectorAll('header')].filter(shown);
  const PRESSABLE = 'a,[role=link],[role=button],button';
  const words = (el) => String(el.innerText || el.textContent || '').replace(/\\s+/g, ' ').trim();
  // Where a control leads when it carries an address: the list of followers of this profile, somewhere else, or nowhere (no address).
  const leads = (el) => {
    const href = el.getAttribute('href');
    if (href === null || href === '' || href === '#') return 'nowhere';
    try { const u = new URL(href, location.href); return u.host === location.host && path(u.pathname) === '/' + handle + '/followers' ? 'followers' : 'elsewhere'; } catch (e) { return 'elsewhere'; }
  };
  const mark = (el, by) => {
    let ref = el.getAttribute('data-ppd-ref');
    if (!ref) { window.__ppdRefCounter = (window.__ppdRefCounter || 0) + 1; ref = 'e' + window.__ppdRefCounter; el.setAttribute('data-ppd-ref', ref); }
    return { ok: true, ref: ref, by: by };
  };
  for (const header of headers) {
    const linked = [...header.querySelectorAll('a[href]')].filter((a) => shown(a) && leads(a) === 'followers');
    if (linked.length > 0) return mark(linked[0], 'address');
  }
  const placed = [];
  for (const header of headers) {
    for (const list of header.querySelectorAll('ul')) {
      const items = [...list.children].filter((c) => c.tagName === 'LI');
      if (items.length !== 3 || !items.every((item) => /\\d/.test(words(item)))) continue;
      const controls = [...items[1].querySelectorAll(PRESSABLE)].filter(shown);
      if (controls.length === 1 && leads(controls[0]) === 'nowhere') placed.push(controls[0]);
    }
  }
  if (placed.length === 1) return mark(placed[0], 'place');
  if (placed.length > 1) return { ok: false, reason: 'no_control' };
  const worded = [];
  for (const header of headers) {
    for (const el of header.querySelectorAll(PRESSABLE)) {
      if (shown(el) && leads(el) === 'nowhere' && /^[\\d.,\\s]*\\d[\\d.,\\s]*[KMB]?\\s+followers?$/i.test(words(el))) worded.push(el);
    }
  }
  return worded.length === 1 ? mark(worded[0], 'words') : { ok: false, reason: 'no_control' };
})()`
}

/** Whether the list is open now: a dialog is on the page, or the address became the list's own. Reads only. */
export function followersOpenedScript(handle: string): string {
  return `(() => {
  /* followers-opened */
  const shown = (el) => { const r = el.getBoundingClientRect(); return r.width > 1 && r.height > 1; };
  const dialog = [...document.querySelectorAll(${JSON.stringify(DIALOGS)})].some(shown);
  const listed = location.pathname.toLowerCase().replace(/\\/+$/, '') === ${JSON.stringify(`/${handle.toLowerCase()}/followers`)};
  return { ok: dialog || listed };
})()`
}

/** Looks for the count of followers until the header is drawn: a page that refuses for another reason than a missing control is not looked at again. */
async function findFollowersControl(page: BrowserPage, handle: string, sleep: (ms: number) => Promise<void>): Promise<Found> {
  let found: Found = { ok: false, reason: 'no_control' }
  for (let look = 0; look < LOOKS; look++) {
    if (look > 0) await sleep(LOOK_GAP_MS)
    found = (await page.read<Found | undefined>(followersControlScript(handle))) ?? { ok: false, reason: 'no_control' }
    if (found.ok || found.reason !== 'no_control') break
  }
  return found
}

/** Whether the list opened within a few looks after the press. */
async function listOpened(page: BrowserPage, handle: string, sleep: (ms: number) => Promise<void>): Promise<boolean> {
  for (let look = 0; look < LOOKS; look++) {
    await sleep(LOOK_GAP_MS)
    if ((await page.read<{ ok: boolean } | undefined>(followersOpenedScript(handle)))?.ok === true) return true
  }
  return false
}

/**
 * Opens the list of followers on the account's own profile, which the page already shows: finds the count of followers, presses it once with the
 * browser's own mouse, and says whether a list opened. Called once in a reading; it never presses a second time and never presses anything else.
 * A header that is still being drawn is waited for (looking presses nothing); a page that is not the own profile is refused at the first look.
 */
export async function openFollowersList(page: BrowserPage, options: { handle: string; hosts: string[]; sleep: (ms: number) => Promise<void> }): Promise<FollowersPressOutcome> {
  const { handle, hosts, sleep } = options
  const found = await findFollowersControl(page, handle, sleep)
  if (!found.ok || !found.ref || !found.by) return { opened: false, reason: found.reason ?? 'no_control' }
  const pressed = await page.pageStep({ do: 'click', ref: found.ref }, hosts)
  // Nothing reached the page: the control left it between the look and the press, or the page is not the platform's any more.
  if (pressed.status === 'not_found' || pressed.status === 'wrong_host') return { opened: false, reason: 'no_control' }
  return (await listOpened(page, handle, sleep)) ? { opened: true, by: found.by } : { opened: false, reason: 'not_opened' }
}
