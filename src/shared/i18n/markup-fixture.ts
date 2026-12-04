// For tests: a screen's markup as the Russian window shows it. The application translates the page in the DOM (`DomTranslationSession`), so what a
// component renders is not yet what the owner reads: words of the owner or of the AI that happen to read like the application's own are rewritten
// unless the component marks them `data-no-i18n`. This reads the markup React renders into the engine's minimal nodes, runs the engine over it, and
// gives back the text. Only what React's static markup holds is read (tags, attributes, text, the few entities React writes).

import { DomTranslationSession, ELEMENT_NODE, TEXT_NODE, TRANSLATABLE_ATTRIBUTES, type DomElementLike, type DomNodeLike } from './dom-engine'

class TextNode implements DomNodeLike {
  readonly nodeType = TEXT_NODE
  readonly childNodes: DomNodeLike[] = []
  parentElement: ElementNode | null = null
  constructor(public nodeValue: string | null) {}
}

class ElementNode implements DomElementLike {
  readonly nodeType = ELEMENT_NODE
  nodeValue: string | null = null
  readonly childNodes: DomNodeLike[] = []
  parentElement: ElementNode | null = null
  constructor(
    readonly tagName: string,
    readonly attrs: Map<string, string>
  ) {}
  getAttribute(name: string): string | null {
    return this.attrs.get(name) ?? null
  }
  setAttribute(name: string, value: string): void {
    this.attrs.set(name, value)
  }
  hasAttribute(name: string): boolean {
    return this.attrs.has(name)
  }
  add(child: TextNode | ElementNode): void {
    child.parentElement = this
    this.childNodes.push(child)
  }
}

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr'])
const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', '#x27': "'", '#39': "'" }
const decode = (text: string): string => text.replace(/&(amp|lt|gt|quot|#x27|#39);/g, (_, name: string) => ENTITIES[name])

function parse(markup: string): ElementNode {
  const root = new ElementNode('DIV', new Map())
  const open: ElementNode[] = [root]
  const token = /<\/([a-zA-Z][\w-]*)>|<([a-zA-Z][\w-]*)((?:\s+[^\s=>/]+(?:="[^"]*")?)*)\s*\/?>|([^<]+)/g
  for (let match = token.exec(markup); match !== null; match = token.exec(markup)) {
    const top = open[open.length - 1]
    if (match[1] !== undefined) {
      if (open.length > 1) open.pop()
    } else if (match[2] !== undefined) {
      const attrs = new Map<string, string>()
      for (const attr of match[3].matchAll(/([^\s=>/]+)(?:="([^"]*)")?/g)) attrs.set(attr[1], decode(attr[2] ?? ''))
      const element = new ElementNode(match[2].toUpperCase(), attrs)
      top.add(element)
      if (!VOID.has(match[2].toLowerCase())) open.push(element)
    } else {
      top.add(new TextNode(decode(match[4])))
    }
  }
  return root
}

/** Every text and every translated attribute of the tree, in the order of the page, one per line. */
function wordsOf(node: DomNodeLike, out: string[]): string[] {
  if (node.nodeType === TEXT_NODE) {
    if ((node.nodeValue ?? '').trim() !== '') out.push(node.nodeValue ?? '')
    return out
  }
  const element = node as ElementNode
  for (const name of TRANSLATABLE_ATTRIBUTES) {
    const value = element.getAttribute(name)
    if (value) out.push(value)
  }
  for (const child of Array.from(element.childNodes)) wordsOf(child, out)
  return out
}

/** The texts and the labels of this markup as the Russian window shows them, one per line. */
export function inRussian(markup: string): string {
  const root = parse(markup)
  new DomTranslationSession().translateSubtree(root, 'ru')
  return wordsOf(root, []).join('\n')
}
