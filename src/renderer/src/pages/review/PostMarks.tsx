import { useState, type ReactNode } from 'react'
import type { Block, Inline } from '../../../../shared/post-format'

/** The marks that only put their words into an element of their own. */
const MARK_TAGS = { strong: 'strong', em: 'em', strike: 'del', sup: 'sup' } as const
type WrappingMark = Extract<Inline, { t: keyof typeof MARK_TAGS }>
const isWrapping = (node: Inline): node is WrappingMark => node.t in MARK_TAGS

/** The marks of a text as React elements: no HTML is ever built from the text, and a link is shown, never followed. A line break inside a paragraph is a space, as the sites join the lines. */
function inline(nodes: Inline[], prefix: string): ReactNode[] {
  return nodes.map((node, index): ReactNode => {
    const key = `${prefix}${index}`
    if (isWrapping(node)) {
      const Tag = MARK_TAGS[node.t]
      return <Tag key={key}>{inline(node.c, `${key}.`)}</Tag>
    }
    switch (node.t) {
      case 'text':
        return node.v
      case 'spoiler':
        return <Spoiler key={key}>{inline(node.c, `${key}.`)}</Spoiler>
      case 'code':
        return <code key={key}>{node.v}</code>
      case 'link':
        return (
          <span key={key} className="post-preview-link" title={node.href}>
            {inline(node.c, `${key}.`)}
          </span>
        )
      case 'image':
        return null
      case 'br':
        return node.hard ? <br key={key} /> : ' '
    }
  })
}

/** Words that stay hidden until they are pressed, as Reddit shows a spoiler (the sketch hides them the same way). */
function Spoiler({ children }: { children: ReactNode }) {
  const [shown, setShown] = useState(false)
  return (
    <span className={`post-preview-spoiler${shown ? ' shown' : ''}`} role="button" tabIndex={0} aria-pressed={shown} title="Spoiler: press to show" onClick={() => setShown((v) => !v)} onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && setShown((v) => !v)}>
      {children}
    </span>
  )
}

/** The items of a list, each moved in by its depth. */
const listItems = (list: Extract<Block, { t: 'ul' | 'ol' }>, key: string): ReactNode[] =>
  list.items.map((item, i) => (
    <li key={i} style={list.depths[i] > 0 ? { marginLeft: `${list.depths[i] * 1.25}em` } : undefined}>
      {inline(item, `${key}.${i}.`)}
    </li>
  ))

function table(block: Extract<Block, { t: 'table' }>, key: string): ReactNode {
  const aligned = (column: number) => {
    const textAlign = block.align[column]
    return textAlign ? { textAlign } : undefined
  }
  const row = (cells: Inline[][], r: number): ReactNode => (
    <tr key={r}>
      {cells.map((cell, i) => (
        <td key={i} style={aligned(i)}>
          {inline(cell, `${key}.${r}.${i}.`)}
        </td>
      ))}
    </tr>
  )
  return (
    <table key={key}>
      <thead>
        <tr>
          {block.head.map((cell, i) => (
            <th key={i} style={aligned(i)}>
              {inline(cell, `${key}.h${i}.`)}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>{block.rows.map(row)}</tbody>
    </table>
  )
}

/** One paragraph, heading, list, quote or table of the text. */
function markedBlock(block: Block, key: string): ReactNode {
  switch (block.t) {
    case 'p':
      return <p key={key}>{inline(block.c, `${key}.`)}</p>
    case 'h': {
      const Tag = `h${Math.min(6, block.level + 1)}` as 'h2'
      return <Tag key={key}>{inline(block.c, `${key}.`)}</Tag>
    }
    case 'ul':
      return <ul key={key}>{listItems(block, key)}</ul>
    case 'ol':
      return (
        <ol key={key} start={block.start}>
          {listItems(block, key)}
        </ol>
      )
    case 'quote':
      return (
        <blockquote key={key}>
          {block.c.map((paragraph, i) => (
            <p key={i}>{inline(paragraph, `${key}.${i}.`)}</p>
          ))}
        </blockquote>
      )
    case 'pre':
      return <pre key={key}>{block.v}</pre>
    case 'table':
      return table(block, key)
    case 'hr':
      return <hr key={key} />
  }
}

/** A marked text as the sketch of a post shows it. */
export const markedBlocks = (list: Block[]): ReactNode[] => list.map((block, index) => markedBlock(block, `b${index}`))
