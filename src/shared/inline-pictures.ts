// The pictures placed in the text of a post as `![alt](media:<id>)`: which there are, and the text without them.

import { FENCE } from './post-blocks'

/** The same mark `post-inline.ts` reads, wherever it stands in a text. */
const PICTURE_IN_TEXT = /!\[[^\]\n]{0,200}\]\(media:([A-Za-z0-9-]{1,64})\)/g
const PICTURE_HERE = /!\[[^\]\n]{0,200}\]\(media:[A-Za-z0-9-]{1,64}\)/

/** The ids of the pictures placed in a text, in the order they first appear. */
export function pictureIdsIn(text: string): string[] {
  const ids: string[] = []
  for (const match of text.matchAll(PICTURE_IN_TEXT)) if (!ids.includes(match[1])) ids.push(match[1])
  return ids
}

/** What stands where a picture was taken out, until the spaces around it are closed up. */
export const GAP = '\u0001'

const isSpace = (c: string): boolean => c === ' ' || c === '\t'

function withoutEndSpaces(text: string): string {
  let end = text.length
  while (end > 0 && isSpace(text[end - 1])) end -= 1
  return text.slice(0, end)
}

/** Where the line goes on after a gap: past the spaces and the gaps next to it. */
function afterGap(line: string, gap: number): number {
  let next = gap + 1
  while (next < line.length && (isSpace(line[next]) || line[next] === GAP)) next += 1
  return next
}

/** Takes the markers of removed pictures out of a line, with the spaces they left: one space stays between two words, none at an edge. Every other space stays. */
export function closeGaps(line: string): string {
  if (!line.includes(GAP)) return line
  let out = ''
  let i = 0
  while (i < line.length) {
    if (line[i] !== GAP) {
      out += line[i]
      i += 1
      continue
    }
    out = withoutEndSpaces(out)
    i = afterGap(line, i)
    const wordBefore = out !== '' && !out.endsWith('\n')
    const wordAfter = i < line.length && line[i] !== '\n'
    if (wordBefore && wordAfter) out += ' '
  }
  return out
}

/** What is left of a list, quote or heading line when its picture was taken out: nothing a reader should see (a bare `-` under a line would turn it into a heading). */
const BARE_MARKER = /^[ \t]*(?:[-*+]|\d{1,2}[.)]|>|#{1,6})[ \t]*$/

/** The line without the pictures `which` accepts; null when they were all a reader could see in it. */
function lineWithout(line: string, which: (id: string) => boolean): string | null {
  let removed = false
  const marked = line.replace(PICTURE_IN_TEXT, (mark, id: string) => {
    if (!which(id)) return mark
    removed = true
    return GAP
  })
  if (!removed) return line
  const rest = closeGaps(marked)
  return rest.trim() === '' || BARE_MARKER.test(rest) ? null : rest
}

/** The mark that closes the code a line stands in or opens; null when the text after the line is not code. */
function fenceAfter(line: string, open: string | null): string | null {
  if (open !== null) return line.trimStart().startsWith(open) ? null : open
  return FENCE.exec(line)?.[1].slice(0, 3) ?? null
}

const endsBlank = (lines: string[]): boolean => lines.length === 0 || lines[lines.length - 1].trim() === ''

/**
 * The text without pictures placed in it (all of them, or those `which` accepts). Only the pictures go: the spaces they leave are closed up,
 * a line that held nothing else goes with its blank line so no gap is left, code (fenced) is not touched, and every other character of the
 * text stays as the owner wrote it.
 */
export function removePictures(source: string, which: (id: string) => boolean = () => true): string {
  if (!PICTURE_HERE.test(source)) return source
  const out: string[] = []
  // A line went with its picture just before: the blank line that follows it goes too.
  let gap = false
  let fence: string | null = null
  for (const line of source.split('\n')) {
    const wasCode = fence !== null
    fence = fenceAfter(line, fence)
    const rest = wasCode || fence !== null ? line : lineWithout(line, which)
    if (rest === null) {
      gap = true
      continue
    }
    if (gap && rest.trim() === '' && endsBlank(out)) continue
    out.push(rest)
    gap = false
  }
  return out.join('\n')
}

/** Pictures placed in a Markdown text, all removed (a platform that takes pictures beside the text, not inside it). */
export const withoutInlinePictures = (source: string): string => removePictures(source).trim()

