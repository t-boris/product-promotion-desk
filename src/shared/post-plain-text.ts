// A post in plain words: what a platform that shows no marks receives, and which marks the text holds.

import { closeGaps, GAP } from './inline-pictures'
import { parseBlocks, type Block } from './post-blocks'
import type { Inline } from './post-inline'

/** The raised forms of the characters that have one. */
const RAISED: Record<string, string> = {
  '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹', '+': '⁺', '-': '⁻', '=': '⁼', '(': '⁽', ')': '⁾',
  a: 'ᵃ', b: 'ᵇ', c: 'ᶜ', d: 'ᵈ', e: 'ᵉ', f: 'ᶠ', g: 'ᵍ', h: 'ʰ', i: 'ⁱ', j: 'ʲ', k: 'ᵏ', l: 'ˡ', m: 'ᵐ', n: 'ⁿ', o: 'ᵒ', p: 'ᵖ', r: 'ʳ', s: 'ˢ', t: 'ᵗ', u: 'ᵘ', v: 'ᵛ', w: 'ʷ', x: 'ˣ', y: 'ʸ', z: 'ᶻ'
}

/** Raised words for a platform that has no superscript: the raised characters where every one has one (m^2 is m²), else the plain way of writing it, `^(some words)`. */
export function raisedWords(words: string): string {
  const raised = [...words].map((c) => RAISED[c])
  if (raised.length > 0 && raised.every((c) => c !== undefined)) return raised.join('')
  return /\s/.test(words) ? `^(${words})` : `^${words}`
}

/** The words of an inline run without its marks: a link shows its address after the words, a picture shows nothing. */
export function inlineToPlain(inlines: Inline[]): string {
  return inlines.map(nodeToPlain).join('')
}

function nodeToPlain(node: Inline): string {
  switch (node.t) {
    case 'text':
    case 'code':
      return node.v
    case 'sup':
      return raisedWords(inlineToPlain(node.c))
    case 'link':
      return linkToPlain(node.href, inlineToPlain(node.c))
    case 'image':
      return GAP
    case 'br':
      return '\n'
    default:
      // Bold, italic, crossed out and hidden words have no plain form: only the words stay.
      return inlineToPlain(node.c)
  }
}

/** A link whose words are its address, or that has no words, shows the address once. */
const linkToPlain = (href: string, words: string): string => (words === href || words === '' ? href : `${words} (${href})`)

/** The marks a text uses that not every platform has: what the owner should be told a platform does with them. */
export interface MarksUsed {
  spoiler: boolean
  table: boolean
  strike: boolean
  superscript: boolean
}

/** Every run of inline marks a block holds. */
function inlineRuns(block: Block): Inline[][] {
  switch (block.t) {
    case 'p':
    case 'h':
      return [block.c]
    case 'ul':
    case 'ol':
      return block.items
    case 'quote':
      return block.c
    case 'table':
      return [...block.head, ...block.rows.flat()]
    case 'pre':
    case 'hr':
      return []
  }
}

/** Which of the less common marks the text holds, read from the parsed text (so a mark inside code or a mark that is not closed does not count). */
export function marksIn(source: string): MarksUsed {
  const used: MarksUsed = { spoiler: false, table: false, strike: false, superscript: false }
  const walk = (nodes: Inline[]): void => {
    for (const node of nodes) {
      if (node.t === 'spoiler') used.spoiler = true
      if (node.t === 'strike') used.strike = true
      if (node.t === 'sup') used.superscript = true
      if ('c' in node) walk(node.c)
    }
  }
  for (const block of parseBlocks(source)) {
    if (block.t === 'table') used.table = true
    inlineRuns(block).forEach(walk)
  }
  return used
}

/** The items of a numbered list as lines. Each depth counts on its own, and a shallower item starts the deeper ones again. */
function numberedLines(list: Extract<Block, { t: 'ol' }>): string {
  const counters: number[] = []
  return list.items
    .map((item, index) => {
      const depth = list.depths[index]
      counters.length = depth + 1
      counters[depth] = (counters[depth] ?? (depth === 0 ? list.start - 1 : 0)) + 1
      return `${'  '.repeat(depth)}${counters[depth]}. ${inlineToPlain(item)}`
    })
    .join('\n')
}

function blockToPlain(block: Block): string {
  switch (block.t) {
    case 'p':
    case 'h':
      return inlineToPlain(block.c)
    case 'ul':
      return block.items.map((item, index) => `${'  '.repeat(block.depths[index])}• ${inlineToPlain(item)}`).join('\n')
    case 'ol':
      return numberedLines(block)
    case 'quote':
      return block.c.map((q) => `“${inlineToPlain(q)}”`).join('\n\n')
    case 'pre':
      return block.v
    case 'table':
      // A platform without tables gets the rows as lines, the cells apart by a bar: the header first.
      return [block.head, ...block.rows].map((row) => row.map((cell) => inlineToPlain(cell)).join(' | ')).join('\n')
    case 'hr':
      return '———'
  }
}

/** A picture taken out of a line is closed up (nothing else in a line is touched, spacing and code included); a line does not end in spaces. */
const tidyLines = (text: string): string =>
  text
    .split('\n')
    .map((line) => closeGaps(line).trimEnd())
    .join('\n')
    .trim()

/** What a platform that shows no marks receives: the words, with headings as lines, lists as bullets and quotes in quotation marks. */
export function toPlainText(source: string): string {
  return parseBlocks(source)
    .map((block) => (block.t === 'pre' ? blockToPlain(block) : tidyLines(blockToPlain(block))))
    .filter((part) => part !== '')
    .join('\n\n')
}
