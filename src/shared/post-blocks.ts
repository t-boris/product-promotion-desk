// The parts of a post under one another: paragraphs, headings, lists, quotes, code and tables (the Markdown subset of the post editor).

import { parseInline, type Inline } from './post-inline'

export type Block =
  | { t: 'p'; c: Inline[] }
  | { t: 'h'; level: 1 | 2 | 3 | 4 | 5 | 6; c: Inline[] }
  /** `depths`: how deep each item is (0 is the top level). */
  | { t: 'ul'; items: Inline[][]; depths: number[] }
  /** `start`: the number the owner gave the first item. */
  | { t: 'ol'; items: Inline[][]; depths: number[]; start: number }
  | { t: 'quote'; c: Inline[][] }
  | { t: 'pre'; v: string }
  /** A table: `align` per column (null: none given), the header cells and the rows of cells. */
  | { t: 'table'; align: ('left' | 'center' | 'right' | null)[]; head: Inline[][]; rows: Inline[][][] }
  | { t: 'hr' }

/** How many spaces end a line: counted from the end, so the cost is the length of the run whatever the line holds. */
function trailingSpaces(line: string): number {
  let n = 0
  while (n < line.length && line[line.length - 1 - n] === ' ') n += 1
  return n
}

/** The lines of one paragraph as inline marks, a line break between lines (hard when the line ends with two spaces). */
function paragraph(lines: string[]): Inline[] {
  const out: Inline[] = []
  lines.forEach((line, index) => {
    const spaces = trailingSpaces(line)
    out.push(...parseInline(line.slice(0, line.length - spaces).trim()))
    if (index < lines.length - 1) out.push({ t: 'br', hard: spaces >= 2 })
  })
  return out
}

const HEADING_OPEN = /^(#{1,6})[ \t]+/

/** A heading line: its level and words. A closing run of `#` is part of the markup only when a space comes before it (`# C#` is a heading about C#). */
function headingOf(line: string): { level: 1 | 2 | 3 | 4 | 5 | 6; text: string } | null {
  const open = HEADING_OPEN.exec(line)
  if (!open) return null
  let text = line.slice(open[0].length).trimEnd()
  let end = text.length
  while (end > 0 && text[end - 1] === '#') end -= 1
  if (end < text.length && (end === 0 || text[end - 1] === ' ' || text[end - 1] === '\t')) text = text.slice(0, end).trimEnd()
  return { level: open[1].length as 1 | 2 | 3 | 4 | 5 | 6, text }
}

const RULE = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/
/** A list line, at any indentation: the indentation says how deep it is. */
const BULLET = /^([ \t]*)[-*+][ \t]+(.*)$/
/** A list number has one or two digits: a line that starts with "2025. Our best year" is a sentence. */
const NUMBERED = /^([ \t]*)(\d{1,2})[.)][ \t]+(.*)$/
const QUOTE = /^[ \t]{0,3}>[ \t]?(.*)$/
export const FENCE = /^[ \t]{0,3}(```+|~~~+)/

/** The width of an indentation, a tab counting as four spaces. */
const indentWidth = (indent: string): number => [...indent].reduce((width, c) => width + (c === '\t' ? 4 : 1), 0)

/** The cells of a table row: the outer bars are optional, a bar written `\\|` is part of a cell. */
function splitRow(line: string): string[] {
  const cells: string[] = []
  let cell = ''
  const body = line.trim()
  for (let i = 0; i < body.length; i += 1) {
    if (body[i] === '\\' && body[i + 1] === '|') {
      cell += '|'
      i += 1
    } else if (body[i] === '|') {
      cells.push(cell)
      cell = ''
    } else cell += body[i]
  }
  cells.push(cell)
  if (body.startsWith('|')) cells.shift()
  if (body.endsWith('|') && !body.endsWith('\\|')) cells.pop()
  return cells.map((c) => c.trim())
}

/** The row under a table's header: `---`, `:---`, `---:` or `:---:` in each column. */
const DELIMITER_CELL = /^:?-{1,}:?$/
function alignmentRow(line: string): ('left' | 'center' | 'right' | null)[] | null {
  if (!line.includes('-') || !line.includes('|')) return null
  const cells = splitRow(line)
  if (cells.length === 0 || !cells.every((c) => DELIMITER_CELL.test(c))) return null
  return cells.map((c) => (c.startsWith(':') && c.endsWith(':') ? 'center' : c.endsWith(':') ? 'right' : c.startsWith(':') ? 'left' : null))
}

/** The most columns and rows of a table that are read; what is beyond is ordinary text (nothing a person pastes makes the parse slow). */
const TABLE_MAX_COLUMNS = 12
const TABLE_MAX_ROWS = 200

/** A line that is a spoiler on its own line, not a quote: `>!words!<`. */
const SPOILER_LINE = /^[ \t]{0,3}>!.*!</

/** A block read from the lines, and the line the text goes on with. */
interface ReadBlock {
  block: Block
  next: number
}

const isBlank = (line: string): boolean => line.trim() === ''
const isListLine = (line: string): boolean => BULLET.test(line) || NUMBERED.test(line)

/** Code between fences, to the closing fence or the end of the text. */
function readCode(lines: string[], at: number): ReadBlock | null {
  const fence = FENCE.exec(lines[at])
  if (!fence) return null
  const mark = fence[1].slice(0, 3)
  let end = at + 1
  while (end < lines.length && !lines[end].trimStart().startsWith(mark)) end += 1
  return { block: { t: 'pre', v: lines.slice(at + 1, end).join('\n') }, next: end + 1 }
}

function readHeading(lines: string[], at: number): ReadBlock | null {
  const heading = headingOf(lines[at])
  return heading && { block: { t: 'h', level: heading.level, c: parseInline(heading.text) }, next: at + 1 }
}

function readRule(lines: string[], at: number): ReadBlock | null {
  return RULE.test(lines[at]) ? { block: { t: 'hr' }, next: at + 1 } : null
}

/** A header line with its row of alignments under it, and the rows that follow. */
function readTable(lines: string[], at: number): ReadBlock | null {
  if (!lines[at].includes('|') || at + 1 >= lines.length) return null
  const align = alignmentRow(lines[at + 1])
  const head = splitRow(lines[at])
  if (!align || head.length !== align.length || head.length > TABLE_MAX_COLUMNS) return null
  const rows: Inline[][][] = []
  let next = at + 2
  while (next < lines.length && lines[next].includes('|') && rows.length < TABLE_MAX_ROWS) {
    const cells = splitRow(lines[next])
    // A row is as wide as the header: a short one is filled, a long one is cut.
    rows.push(head.map((_, column) => parseInline(cells[column] ?? '')))
    next += 1
  }
  return { block: { t: 'table', align, head: head.map((cell) => parseInline(cell)), rows }, next }
}

/** How deep a list item is: how many shallower indentations are open above it. `open` holds them, and takes in this one. */
function itemDepth(open: number[], width: number): number {
  while (open.length > 0 && open[open.length - 1] > width) open.pop()
  if (open.length === 0 || open[open.length - 1] < width) open.push(width)
  return open.length - 1
}

/** A line indented under an item goes on with that item instead of ending the list. */
const continuesItem = (line: string): boolean =>
  !isBlank(line) && indentWidth(/^[ \t]*/.exec(line)?.[0] ?? '') >= 2 && !isListLine(line) && !FENCE.test(line)

function readList(lines: string[], at: number): ReadBlock | null {
  if (!isListLine(lines[at])) return null
  const ordered = !BULLET.test(lines[at])
  const kind = ordered ? NUMBERED : BULLET
  const items: Inline[][] = []
  const depths: number[] = []
  const indents: number[] = []
  let next = at
  for (; next < lines.length; next += 1) {
    const match = kind.exec(lines[next])
    if (match) {
      items.push(parseInline(match[ordered ? 3 : 2]))
      depths.push(itemDepth(indents, indentWidth(match[1])))
    } else if (continuesItem(lines[next])) {
      items[items.length - 1] = [...items[items.length - 1], { t: 'br', hard: false }, ...parseInline(lines[next].trim())]
    } else break
  }
  const start = Number(NUMBERED.exec(lines[at])?.[2] ?? 1)
  return { block: ordered ? { t: 'ol', items, depths, start } : { t: 'ul', items, depths }, next }
}

/** The words of a quoted line; null when the line is not one (a spoiler on its own line begins with the same character). */
const quotedWords = (line: string): string | null => (SPOILER_LINE.test(line) ? null : (QUOTE.exec(line)?.[1] ?? null))

function readQuote(lines: string[], at: number): ReadBlock | null {
  if (quotedWords(lines[at]) === null) return null
  const paragraphs: string[][] = [[]]
  let next = at
  for (; next < lines.length; next += 1) {
    const words = quotedWords(lines[next])
    if (words === null) break
    if (isBlank(words)) paragraphs.push([])
    else paragraphs[paragraphs.length - 1].push(words)
  }
  return { block: { t: 'quote', c: paragraphs.filter((p) => p.length > 0).map(paragraph) }, next }
}

/** Tried in this order: a line of dashes is a rule before it is a list. */
const BLOCK_READERS = [readCode, readHeading, readRule, readTable, readList, readQuote]

function blockAt(lines: string[], at: number): ReadBlock | null {
  for (const read of BLOCK_READERS) {
    const found = read(lines, at)
    if (found) return found
  }
  return null
}

export function parseBlocks(source: string): Block[] {
  const lines = source.replace(/\r\n?/g, '\n').split('\n')
  const blocks: Block[] = []
  let para: string[] = []
  const endParagraph = (): void => {
    if (para.length > 0) blocks.push({ t: 'p', c: paragraph(para) })
    para = []
  }
  let i = 0
  while (i < lines.length) {
    const found = isBlank(lines[i]) ? null : blockAt(lines, i)
    if (found) {
      endParagraph()
      blocks.push(found.block)
      i = found.next
      continue
    }
    if (isBlank(lines[i])) endParagraph()
    else para.push(lines[i])
    i += 1
  }
  endParagraph()
  return blocks
}
