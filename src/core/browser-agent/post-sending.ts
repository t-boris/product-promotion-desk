// Waiting for a site to finish sending a post after the press that publishes it.
//
// A site goes on working after the press: it uploads the pictures or the video, processes them, and only then is the post out. The page that does
// this is the mission's own page, and closing it (or opening another address in it) ends the upload. So the application, not the AI, looks at that
// page until the site has finished, and only then lets the page go. What "still sending" looks like is one small vocabulary for every site: no
// branch here names a platform.

import type { BrowserPage } from '../ports'
import { formTextScript, normalizeText, parseHeldText, type ApprovedContent } from './post-submit'

/** The longest the application waits for a post of text or pictures: a site that takes longer than this is not known to be sending at all. */
export const SENDING_BOUND_MS = 3 * 60_000
/** The longest it waits when the post has a video: an upload of a few hundred megabytes and the site's reading of it take minutes. */
export const SENDING_BOUND_VIDEO_MS = 15 * 60_000
/** How long between two looks while the page shows that it is sending. */
export const SENDING_POLL_MS = 3000
/** How long after a look that showed nothing before the look that confirms it: this is all an ordinary post waits. */
export const SENDING_QUIET_GAP_MS = 1500
/** A page that cannot be read this many looks in a row (it was closed, or the owner took it) is not waited for any longer. */
const UNREADABLE_LOOKS = 3
/** How much of the approved text is looked for on the page: the beginning is enough to know it, and a site may cut a long text short. */
const NEEDLE_LENGTH = 60
/** A text shorter than this is not looked for: a few letters are on every page. */
const NEEDLE_MIN = 12

/** What one look at the page found. `busy` and `done` name signs (never words of the page): they go to the log. */
export interface SendingLook {
  busy: string[]
  done: string | null
  /** The approved text is shown on the page outside every field and every dialog. */
  textShown: boolean
}

/**
 * How the wait ended:
 *  - `finished`: the page showed a done sign, or nothing that sends on two looks in a row;
 *  - `still_sending`: the bound passed and the page still showed that it sends;
 *  - `stopped`: the owner stopped the mission;
 *  - `unreadable`: the page could not be looked at (it is gone, or the owner holds it).
 */
export interface SendingWait {
  state: 'finished' | 'still_sending' | 'stopped' | 'unreadable'
  waitedMs: number
  /** The bound that held for this post, for the words of the result. */
  boundMs: number
  /** The signs of the last look, for the log. */
  signs: string[]
}

/**
 * Marks the dialog the publishing control sits in, just before the press, so that the looks afterwards can tell whether that dialog is still open.
 * Only a modal dialog is marked: a comment form of a page stays where it is after its comment is out, and says nothing. The mark is an attribute
 * of the application's own, like the labels of a snapshot; a new document has none.
 */
export function markComposerScript(ref: string): string {
  return `(() => {
  /* ppd-mark-composer */
  const find = (root) => {
    const hit = root.querySelector('[data-ppd-ref="${ref.replace(/[^a-z0-9]/gi, '')}"]');
    if (hit) return hit;
    for (const el of root.querySelectorAll('*')) { if (el.shadowRoot) { const inner = find(el.shadowRoot); if (inner) return inner; } }
    return null;
  };
  for (const old of document.querySelectorAll('[data-ppd-composer]')) old.removeAttribute('data-ppd-composer');
  const control = find(document);
  const dialog = control ? control.closest('[role=dialog],[aria-modal=true],dialog') : null;
  if (dialog) dialog.setAttribute('data-ppd-composer', '1');
  return Boolean(dialog);
})()`
}

/** The words of a short line that says the site is sending, how far it is, or that it is done: a part of the text of the look below, which runs in the page. */
const SENDING_VOCABULARY = `  const BUSY = /^(?:(?:posting|sharing|uploading|processing|publishing|sending)(?:\\s+(?:your\\s+)?(?:post|reel|video|photos?|media|files?))?\\s*(?:[.…]+|\\d{1,3}\\s?%)?|(?:your\\s+)?(?:post|reel|video)\\s+is\\s+(?:still\\s+)?(?:being\\s+)?(?:posting|processing|processed|uploading|uploaded|publishing|published)[.…]*|публикуется[.…]*|публикация[.…]+|загружается[.…]*|загрузка[.…]*(?:\\s*\\d{1,3}\\s?%)?|обрабатывается[.…]*|отправляется[.…]*)$/i;
  const PERCENT = /^(?:(?:upload(?:ing|ed)?|post(?:ing|ed)?|process(?:ing|ed)?|shar(?:ing|ed)|publish(?:ing|ed)?|загрузка|загружено)\\s*:?\\s*)?\\d{1,3}\\s?%(?:\\s*(?:uploaded|done|complete|загружено))?$/i;
  const DONE = /^(?:(?:your\\s+)?(?:post|reel|video|photo|thread|comment|reply)\\s+(?:has\\s+been\\s+|was\\s+|is\\s+)?(?:shared|posted|published|sent|live)[.!]?|posted[.!]?|(?:ваш[аи]?\\s+)?(?:публикация|пост|видео|комментарий|ответ)\\s+(?:опубликован[аоы]?|отправлен[аоы]?)[.!]?|опубликовано[.!]?)$/i;`

/**
 * One look at the page for the signs that the site is still sending, and for the signs that it has finished. Read-only.
 *
 * Still sending: a progress bar or a part marked busy that is on the screen and not inside a feed (a feed keeps a loader of its own at its end);
 * a short line of the page that says so (Posting, Sharing, Uploading, Processing, Publishing, a percentage); the dialog the press was made in
 * (`markComposerScript`) still open. Finished: a short line that says so ("Your post has been shared", "Reel shared", "Posted"). The words of a
 * post in a feed are never read as either: only lines outside articles count.
 */
export function sendingProbeScript(needle: string | null): string {
  return `(() => {
  /* ppd-sending */
  const NEEDLE = ${JSON.stringify(needle)};
${SENDING_VOCABULARY}
  const inView = (el) => {
    const rects = el.getClientRects();
    if (rects.length === 0) return false;
    const style = getComputedStyle(el);
    if (style.visibility === 'hidden' || style.display === 'none' || Number(style.opacity) === 0) return false;
    const box = el.getBoundingClientRect();
    return box.bottom > 0 && box.top < window.innerHeight && box.right > 0 && box.left < window.innerWidth;
  };
  const inFeed = (el) => Boolean(el.closest('[role=feed],[role=article],article'));
  const busy = new Set();
  let done = null;
  let textShown = false;
  let nodes = 0;
  const seen = new Set();
  const walk = (root) => {
    if (!root || seen.has(root)) return;
    seen.add(root);
    for (const el of root.querySelectorAll('progress,[role=progressbar],[aria-busy=true]')) {
      if (inFeed(el) || !inView(el)) continue;
      busy.add(el.matches('[aria-busy=true]') && !el.matches('progress,[role=progressbar]') ? 'aria-busy' : 'progressbar');
    }
    const composer = root.querySelector('[data-ppd-composer]');
    if (composer && composer.getClientRects().length > 0) busy.add('composer-open');
    const texts = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = texts.nextNode(); node && nodes < 30000; node = texts.nextNode()) {
      nodes += 1;
      const parent = node.parentElement;
      if (!parent || /^(?:script|style|noscript|textarea|option)$/i.test(parent.tagName)) continue;
      const line = String(node.nodeValue || '').replace(/\\s+/g, ' ').trim();
      if (line.length < 2) continue;
      const editable = parent.isContentEditable || Boolean(parent.closest('input,textarea,[role=textbox]'));
      if (NEEDLE && !textShown && !editable && line.toLowerCase().includes(NEEDLE) && !parent.closest('[role=dialog],[aria-modal=true],dialog,form') && inView(parent)) textShown = true;
      if (line.length > 80 || editable || inFeed(parent)) continue;
      const says = BUSY.test(line) ? 'busy' : PERCENT.test(line) ? 'percent' : DONE.test(line) ? 'done' : null;
      if (!says || !inView(parent)) continue;
      if (says === 'done') done = 'words';
      else busy.add(says === 'percent' ? 'percent' : 'words');
    }
    for (const el of root.querySelectorAll('*')) if (el.shadowRoot) walk(el.shadowRoot);
  };
  if (document.body) walk(document.body);
  return { busy: [...busy], done, textShown };
})()`
}

const SIGNS = new Set(['progressbar', 'aria-busy', 'composer-open', 'words', 'percent'])

/** Checks the shape of what the page answered to `sendingProbeScript`; null when it is not an answer. */
export function parseSendingLook(raw: unknown): SendingLook | null {
  if (typeof raw !== 'object' || raw === null) return null
  const r = raw as Record<string, unknown>
  if (!Array.isArray(r.busy)) return null
  return { busy: r.busy.filter((s): s is string => typeof s === 'string' && SIGNS.has(s)), done: r.done === 'words' ? 'words' : null, textShown: r.textShown === true }
}

/** The beginning of the approved text (else of its title) as it is looked for on the page, or null when it is too short to tell from any other. */
export function sendingNeedle(content: Pick<ApprovedContent, 'text' | 'title'>): string | null {
  for (const source of [content.text, content.title ?? '']) {
    // The first line long enough to be told from any other: a site draws the lines of a text as elements of their own.
    const line = source
      .split('\n')
      .map((l) => normalizeText(l).toLowerCase())
      .find((l) => l.length >= NEEDLE_MIN)
    if (line) return line.slice(0, NEEDLE_LENGTH)
  }
  return null
}

/** Whether the approved post carries a video: the files are named by the application (`approvedFilesOf`). */
export const hasVideo = (content: Pick<ApprovedContent, 'attachments'>): boolean => (content.attachments ?? []).some((file) => /^video-/.test(file.name))

/** One look: the signs of the page, and the approved text still sitting in a field a person can see (the site has not taken it yet). */
export async function lookAtSending(page: BrowserPage, needle: string | null): Promise<SendingLook | null> {
  const look = parseSendingLook(await page.read<unknown>(sendingProbeScript(needle)))
  if (!look) return null
  if (needle) {
    const held = parseHeldText(await page.read<unknown>(formTextScript())) ?? []
    // A hidden input a site mirrors its editor into may keep the text for as long as the page lives: only a field on the screen counts.
    if (held.some((h) => !h.field.startsWith('input hidden') && normalizeText(h.text).toLowerCase().includes(needle))) look.busy.push('text-in-field')
  }
  return look
}

/** A look that ends the wait: the site says it is done, or shows the text as published and nothing that sends. */
const isDone = (look: SendingLook): boolean => look.done !== null || (look.textShown && look.busy.length === 0)

export interface SendingWaitDeps {
  /** One look at the mission's own page; rejects when the page cannot be used. */
  look: () => Promise<SendingLook | null>
  sleep: (ms: number) => Promise<void>
  signal: AbortSignal
  boundMs: number
  /** Told after each look that did not end the wait, with the time waited so far. */
  waiting: (waitedMs: number) => void
}

/** How many looks in a row showed nothing that sends, and how many could not read the page. */
interface LooksInARow {
  quiet: number
  unreadable: number
}

/** A page between two documents answers nothing for a moment: one such look is not the end, and it is not a quiet look either. */
function countLook(before: LooksInARow, look: SendingLook | null): LooksInARow {
  if (!look) return { quiet: 0, unreadable: before.unreadable + 1 }
  return { quiet: look.busy.length === 0 ? before.quiet + 1 : 0, unreadable: 0 }
}

/** What a look showed, as it is kept for the report of the wait. */
const signsOf = (look: SendingLook): string[] => (look.done ? ['done'] : look.busy)

/** How a look ends the wait; null when the page is looked at again. */
function endedByLook(look: SendingLook | null, inARow: LooksInARow): SendingWait['state'] | null {
  if (!look) return inARow.unreadable >= UNREADABLE_LOOKS ? 'unreadable' : null
  return isDone(look) || inARow.quiet >= 2 ? 'finished' : null
}

/** How the wait ends when the bound has passed, by its last look. */
function stateAtBound(look: SendingLook | null): SendingWait['state'] {
  if (!look) return 'unreadable'
  return look.busy.length > 0 ? 'still_sending' : 'finished'
}

/**
 * Looks at the page until the site has finished sending, the bound passes or the owner stops the mission. Nothing here presses, opens or closes
 * anything. The time is counted from the waits between the looks, so a slow look never shortens the bound.
 */
export async function waitForSending(deps: SendingWaitDeps): Promise<SendingWait> {
  let waited = 0
  let inARow: LooksInARow = { quiet: 0, unreadable: 0 }
  let signs: string[] = []
  const end = (state: SendingWait['state']): SendingWait => ({ state, waitedMs: waited, boundMs: deps.boundMs, signs })
  for (;;) {
    if (deps.signal.aborted) return end('stopped')
    // A look that fails is a page that cannot be read now: the same as one that answers nothing.
    const look = await deps.look().catch(() => null)
    if (deps.signal.aborted) return end('stopped')
    if (look) signs = signsOf(look)
    inARow = countLook(inARow, look)
    const ended = endedByLook(look, inARow)
    if (ended) return end(ended)
    if (waited >= deps.boundMs) return end(stateAtBound(look))
    // The first look that shows nothing is confirmed without telling the owner of a wait: an ordinary post has none.
    if (inARow.quiet === 0) deps.waiting(waited)
    const pause = inARow.quiet > 0 ? SENDING_QUIET_GAP_MS : SENDING_POLL_MS
    await deps.sleep(pause)
    waited += pause
  }
}

/** What the owner reads when the bound passed and the site still showed that it was sending: the one case the mission's window stays open. */
export const stillSendingWords = (boundMs: number): string =>
  `The site was still sending the post after ${Math.round(boundMs / 60_000)} minutes; the browser window was left open so it can finish. Look at the page and say whether it was published.`
