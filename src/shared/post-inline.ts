// The marks inside a line of a post: emphasis, code, links, spoilers and the pictures placed in the text (the Markdown subset of the post editor).

export type Inline =
  | { t: 'text'; v: string }
  | { t: 'strong'; c: Inline[] }
  | { t: 'em'; c: Inline[] }
  | { t: 'code'; v: string }
  /** `~~words~~`: crossed out. */
  | { t: 'strike'; c: Inline[] }
  /** `^word` or `^(some words)`: raised (Reddit's way of writing it). */
  | { t: 'sup'; c: Inline[] }
  /** `>!words!<`: hidden until the reader presses it (Reddit's way of writing it). */
  | { t: 'spoiler'; c: Inline[] }
  | { t: 'link'; href: string; c: Inline[] }
  | { t: 'image'; alt: string; id: string }
  /** A line break inside a paragraph. `hard`: the line ended with two spaces or a backslash; Reddit joins the lines of a soft break. */
  | { t: 'br'; hard: boolean }

/**
 * A picture placed in the text: `![alt](media:<id>)`. The alt text and the id are bounded, so no text can make a search for one slow, and
 * every reader of a text (the parser, the preview, the check, the editor) agrees on what is one. `inline-pictures.ts` finds them in a whole text.
 */
const MEDIA_IMAGE = /^!\[([^\]\n]{0,200})\]\(media:([A-Za-z0-9-]{1,64})\)/
const LINK = /^\[([^\]\n]+)\]\((https?:\/\/[^\s()]+)\)/i
const BARE_URL = /^https?:\/\/[^\s<>]+/i
const ESCAPABLE = /[\\`*_{}[\]()#+\-.!>~|^]/
const WORD = /[\p{L}\p{N}]/u

/**
 * One parse scans at most this many characters looking for closing marks; what is not closed within it is plain text. It also bounds how
 * deep marks can nest (a level costs the scan to its closing mark, so a few hundred levels use it up) and how long a text of unclosed
 * marks can take: nothing a person pastes makes this slow or overflow the stack.
 */
const SCAN_BUDGET = 200_000

/**
 * The end of a bare web address that starts at `from` (and is not part of a word), or -1. An address is taken whole: the marks inside it
 * (`_next/static/_build_/x.js`, a segment written between asterisks) are part of it, and the punctuation that closes a sentence or a mark is not.
 */
function urlEnd(source: string, from: number): number {
  if (from > 0 && WORD.test(source[from - 1])) return -1
  const match = BARE_URL.exec(source.slice(from, from + 2048))
  if (!match) return -1
  return from + match[0].replace(/[.,;:!?'")\]*_~]+$/, '').length
}

/** A mark may open where a word does not run into it, and close where the word it closes does not run on: `5*3 and 2*4` and `snake_case` have no marks. */
const opens = (source: string, at: number): boolean => at === 0 || !WORD.test(source[at - 1])
const closes = (source: string, after: number): boolean => after >= source.length || !WORD.test(source[after])

/**
 * The superscript that starts at `at` (a `^`), Reddit's way: `^word` raises the characters up to the next space or `^`, `^(some words)` raises what is between the
 * brackets. It must raise a letter or a digit, so `^_^` stays an emoticon. Null when there is none.
 */
function superscriptAt(source: string, at: number): { words: string; end: number } | null {
  if (source[at + 1] === '(') {
    const close = source.indexOf(')', at + 2)
    if (close > at + 2 && close - at < 400) return { words: source.slice(at + 2, close), end: close + 1 }
    return null
  }
  let end = at + 1
  while (end < source.length && !/[\s^]/.test(source[end])) end += 1
  const words = source.slice(at + 1, end)
  return /[\p{L}\p{N}]/u.test(words) && words.length <= 200 ? { words, end } : null
}

/** Inline marks. A mark that is not closed is plain text; nothing here can fail, and no text can make it slow or deep. */
export function parseInline(source: string): Inline[] {
  return inlines(source, { left: SCAN_BUDGET })
}

/** What the scan is allowed to cost, shared by a text and everything nested in it. */
interface Budget {
  left: number
}

/** One pass over a text. */
interface Scan {
  source: string
  budget: Budget
  /** Where a search for each kind of closing mark came up empty: no later opener of that kind can find one either, so the search is made once. */
  none: Record<string, number>
}

/** What stands at a place of the text: a node, or characters that are plain text; `end` is where the text goes on. */
type Found = { node: Inline; end: number } | { plain: string; end: number }

function inlines(source: string, budget: Budget): Inline[] {
  const scan: Scan = { source, budget, none: {} }
  const out: Inline[] = []
  let text = ''
  const flush = (): void => {
    if (text) out.push({ t: 'text', v: text })
    text = ''
  }
  let i = 0
  while (i < source.length) {
    const found = READERS[source[i]]?.(scan, i) ?? { plain: source[i], end: i + 1 }
    if ('node' in found) {
      flush()
      out.push(found.node)
    } else text += found.plain
    i = found.end
  }
  flush()
  return out
}

/** The reader of each character that can begin a mark; null from a reader: the character is plain text. */
const READERS: Partial<Record<string, (scan: Scan, at: number) => Found | null>> = {
  '\\': readEscape,
  '`': readCode,
  h: readAddress,
  H: readAddress,
  '>': readSpoiler,
  '~': readStrike,
  '^': readSuperscript,
  '!': readImage,
  '[': readLink,
  '*': readEmphasis,
  _: readEmphasis
}

function readEscape({ source }: Scan, at: number): Found | null {
  if (at + 1 >= source.length) return null
  const next = source[at + 1]
  if (next === '\n') return { node: { t: 'br', hard: true }, end: at + 2 }
  return ESCAPABLE.test(next) ? { plain: next, end: at + 2 } : null
}

function readCode({ source }: Scan, at: number): Found | null {
  const close = source.indexOf('`', at + 1)
  return close > at + 1 ? { node: { t: 'code', v: source.slice(at + 1, close) }, end: close + 1 } : null
}

function readAddress({ source }: Scan, at: number): Found | null {
  const end = urlEnd(source, at)
  return end > at ? { plain: source.slice(at, end), end } : null
}

/** `>!words!<`: the words are found by the first `!<` after them; no closing mark, no spoiler. */
function readSpoiler({ source, budget }: Scan, at: number): Found | null {
  if (source[at + 1] !== '!') return null
  const close = source.indexOf('!<', at + 2)
  if (close <= at + 2 || budget.left <= 0) return null
  budget.left -= close - at
  return { node: { t: 'spoiler', c: inlines(source.slice(at + 2, close), budget) }, end: close + 2 }
}

function readStrike(scan: Scan, at: number): Found | null {
  if (scan.source[at + 1] !== '~' || scan.source[at + 2] === '~') return null
  const marked = markedWords(scan, at, '~~')
  return marked && { node: { t: 'strike', c: marked.words }, end: marked.end }
}

function readSuperscript({ source, budget }: Scan, at: number): Found | null {
  const sup = superscriptAt(source, at)
  return sup && { node: { t: 'sup', c: inlines(sup.words, budget) }, end: sup.end }
}

function readImage({ source }: Scan, at: number): Found | null {
  const image = MEDIA_IMAGE.exec(source.slice(at, at + 300))
  return image && { node: { t: 'image', alt: image[1], id: image[2] }, end: at + image[0].length }
}

function readLink({ source, budget }: Scan, at: number): Found | null {
  const link = LINK.exec(source.slice(at, at + 2200))
  return link && { node: { t: 'link', href: link[2], c: inlines(link[1], budget) }, end: at + link[0].length }
}

/** `**strong**` or `*em*`, with asterisks or underscores. */
function readEmphasis(scan: Scan, at: number): Found | null {
  const { source } = scan
  const ch = source[at]
  // A run of marks: four or more (a rule, a blank to fill in, a row of stars) is plain text, and so is one that is followed by a space.
  let run = 1
  while (source[at + run] === ch) run += 1
  if (run >= 4 || spaceAt(source, at + run)) return { plain: ch.repeat(run), end: at + run }
  const strong = run > 1 ? markedWords(scan, at, ch + ch) : null
  if (strong) return { node: { t: 'strong', c: strong.words }, end: strong.end }
  const em = markedWords(scan, at, ch)
  return em && { node: { t: 'em', c: em.words }, end: em.end }
}

/** Whether a space stands at a place; the end of the text counts as one. */
const spaceAt = (source: string, at: number): boolean => /\s/.test(source[at] ?? ' ')

/** The words between `mark` at `at` and the mark that closes it; null when it opens nothing or is not closed. */
function markedWords(scan: Scan, at: number, mark: string): { words: Inline[]; end: number } | null {
  const { source, budget } = scan
  const from = at + mark.length
  if (!opens(source, at) || spaceAt(source, from)) return null
  const close = findClose(scan, from, mark)
  if (close <= from || /\s/.test(source[close - 1])) return null
  return { words: inlines(source.slice(from, close), budget), end: close + mark.length }
}

/**
 * The position of the closing mark, skipping escapes, code and web addresses; -1 when there is none, or when the scan has used its budget.
 * A closing mark that ends a run (`***both***`) is taken at the end of the run, so the marks left over belong to the mark inside.
 */
function findClose({ source, budget, none }: Scan, from: number, mark: string): number {
  if (from >= (none[mark] ?? Infinity)) return -1
  for (let i = from; i < source.length; i += 1) {
    if (budget.left <= 0) return -1
    budget.left -= 1
    const last = lastSkipped(source, i, mark)
    if (last > i) i = last
    else if (source.startsWith(mark, i) && closes(source, i + mark.length)) return endOfRun(source, i, mark)
  }
  none[mark] = Math.min(none[mark] ?? from, from)
  return -1
}

/** The last character of what a search for `mark` passes over whole at `i` (an escape, code, a web address, a doubled mark); `i` when there is nothing. */
function lastSkipped(source: string, i: number, mark: string): number {
  const ch = source[i]
  if (ch === '\\') return i + 1
  if (ch === '`') return Math.max(i, source.indexOf('`', i + 1))
  if (ch === 'h' || ch === 'H') return Math.max(i, urlEnd(source, i) - 1)
  // `**` inside `*words*` opens or closes a mark of its own.
  return mark.length === 1 && ch === mark && source[i + 1] === mark ? i + 1 : i
}

/** Where a closing mark of two characters stands when it is taken at the end of its run. */
function endOfRun(source: string, close: number, mark: string): number {
  let at = close
  while (mark.length === 2 && source[at + 2] === mark[0]) at += 1
  return at
}
