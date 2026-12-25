// The page as the AI sees it (DEC-017): every element a person could use, labelled "e12", plus what the site says. The idea and most of
// the script come from MarkView's browser snapshot (the tool the owner already works with): a label per element, so the AI points at
// "e12" instead of inventing a selector, and the application can refuse any label that is not on the page.
//
// The page text and the element names are UNTRUSTED (a site can write anything). They only ever go to a tool-free engine, fenced as
// data, and the engine's answer is checked against this snapshot before anything is done.
//
// The parts: what a snapshot is (snapshot-model.ts), the script that makes one in the page (snapshot-script.ts), the check of what came back
// (snapshot-parse.ts), and here the snapshot in words for the AI.

import { takesLine } from './file-input'
import type { PageSnapshot, SnapshotElement } from './snapshot-model'

export { acceptsFile, takesLine } from './file-input'
export { MAX_POST_TEXT, SNAPSHOT_MAX_ELEMENTS } from './snapshot-model'
export type { PageSnapshot, SnapshotElement, SnapshotPicture, SnapshotPost, SnapshotStat } from './snapshot-model'
export { parseSnapshot } from './snapshot-parse'
export { snapshotScript, type SnapshotOptions } from './snapshot-script'

/** Where the screen is on the page, in words for the AI: at the top, somewhere in the middle (with how far), or at the bottom. */
export function describeScroll(snapshot: Pick<PageSnapshot, 'scroll'>): string | null {
  const scroll = snapshot.scroll
  if (!scroll) return null
  if (scroll.max <= 4) return 'The page fits on the screen: there is nothing to scroll to.'
  if (scroll.top <= 4) return 'The screen is at the top of the page. There is more below: scroll down to see it.'
  if (scroll.max - scroll.top <= 4) return 'The screen is at the bottom of the page. There is more above.'
  return `The screen is ${Math.round((scroll.top / scroll.max) * 100)}% of the way down the page. There is more above and below.`
}

/** Where the list in the open dialog is, in words for the AI. Null when the look did not read it (no dialog is open, or the look is not at a list). */
export function describeBox(snapshot: Pick<PageSnapshot, 'box'>): string | null {
  const box = snapshot.box
  if (!box) return null
  if (box.max <= 4) return 'A dialog is open and what it lists fits in it: there is nothing more to scroll to in it.'
  if (box.top <= 4) return 'A dialog is open and its list is at the top. There is more below: scroll down to see it.'
  if (box.max - box.top <= 4) return 'A dialog is open and its list is at the bottom.'
  return `A dialog is open and its list is ${Math.round((box.top / box.max) * 100)}% of the way down. There is more above and below.`
}

/** The pictures as one line each, for the AI: `[p1] 640×480 "what it shows" https://…`. Only a mission that looks at posts is shown them. */
export function renderPictures(snapshot: PageSnapshot): string {
  const pictures = snapshot.pictures ?? []
  if (pictures.length === 0) return ''
  return pictures.map((p, i) => `[p${i + 1}] ${p.width}×${p.height}${p.alt ? ` "${p.alt}"` : ''} ${p.src}${p.offscreen ? ' (off screen)' : ''}`).join('\n')
}

/**
 * One line per element, the way MarkView lists them: `[e12] input:text "First name" value="Natal" (required)`. `wholeLinks` lists a link by its whole
 * address instead of its path cut short (the watch mission records and opens posts by their addresses, DEC-042).
 */
export function renderElements(snapshot: PageSnapshot, wholeLinks = false): string {
  if (snapshot.elements.length === 0) return '(nothing to use on this page)'
  return snapshot.elements.map((e) => `[${e.ref}] ${e.role} "${e.name}"${linkWords(e, wholeLinks)}${contentWords(e)}${purposeWords(e)}${stateWords(e)}`).join('\n')
}

function linkWords(e: SnapshotElement, wholeLinks: boolean): string {
  if (!e.to) return ''
  return ` -> ${wholeLinks && e.href ? e.href : e.to}`
}

/** What the element holds: its mark, its value and the options of a list. */
function contentWords(e: SnapshotElement): string {
  let words = ''
  if (e.checked !== undefined) words += e.checked ? ' [checked]' : ' [unchecked]'
  if (e.value) words += ` value="${e.value}"`
  if (e.options && e.options.length > 0) words += ` options: ${e.options.join(' | ')}`
  return words
}

/** What a file input takes, and what the page says around it. */
function purposeWords(e: SnapshotElement): string {
  const takes = e.role === 'input:file' ? ` takes ${takesLine(e)}` : ''
  return e.near ? `${takes} in "${e.near}"` : takes
}

function stateWords(e: SnapshotElement): string {
  return `${e.offscreen ? ' (off screen)' : ''}${e.required ? ' (required)' : ''}${e.disabled ? ' (disabled)' : ''}`
}

/**
 * What a look shows, as one string: the elements as listed, the text of the page and how many pictures it holds, not where it is scrolled to. Two looks
 * with the same string show the same page, so a step that changed nothing a person could see is told by it.
 */
export function snapshotSignature(snapshot: PageSnapshot): string {
  return `${renderElements(snapshot, true)}\n${snapshot.text}\n${snapshot.pictures?.length ?? 0}`
}
