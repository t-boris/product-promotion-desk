// For tests: a page small enough to write by hand and real enough to run the scripts the application puts into a page (`runInNewContext`). It is a
// tree of elements with attributes, text and a size, and it answers the selectors those scripts use: a tag, `[attr]`, `[attr=value]`, the two
// together, a list of them with commas, and "a b" for an element inside another. Nothing more is promised.
import { runInNewContext } from 'node:vm'

export interface ElSpec {
  attrs?: Record<string, string>
  text?: string
  /** Not drawn: it has no size, as a hidden element has none. */
  hidden?: boolean
  /** Where it is in the window and how large (default: 200 by 30 at 10, 10). */
  rect?: { left: number; top: number; width: number; height: number }
  /** How tall the element is inside, and how much it holds: a box scrolls when it holds more than it shows and its overflow says so. */
  clientHeight?: number
  scrollHeight?: number
  overflowY?: string
}

export class El {
  readonly nodeType = 1
  readonly shadowRoot = null
  readonly attributes = new Map<string, string>()
  readonly children: El[] = []
  parentElement: El | null = null
  constructor(
    readonly tag: string,
    readonly spec: ElSpec = {},
    children: El[] = []
  ) {
    for (const [name, value] of Object.entries(spec.attrs ?? {})) this.attributes.set(name, value)
    for (const child of children) this.append(child)
  }
  append(child: El): El {
    child.parentElement = this
    this.children.push(child)
    return child
  }
  remove(): void {
    const siblings = this.parentElement?.children
    if (siblings) siblings.splice(siblings.indexOf(this), 1)
    this.parentElement = null
  }
  get tagName(): string {
    return this.tag.toUpperCase()
  }
  get innerText(): string {
    return [this.spec.text ?? '', ...this.children.map((child) => child.innerText)].filter((part) => part !== '').join(' ')
  }
  get textContent(): string {
    return this.innerText
  }
  get clientHeight(): number {
    return this.spec.clientHeight ?? this.getBoundingClientRect().height
  }
  get scrollHeight(): number {
    return this.spec.scrollHeight ?? this.clientHeight
  }
  getAttribute(name: string): string | null {
    return this.attributes.get(name) ?? null
  }
  setAttribute(name: string, value: string): void {
    this.attributes.set(name, value)
  }
  getBoundingClientRect(): { left: number; top: number; right: number; bottom: number; width: number; height: number } {
    const rect = this.spec.hidden ? { left: 0, top: 0, width: 0, height: 0 } : (this.spec.rect ?? { left: 10, top: 10, width: 200, height: 30 })
    return { ...rect, right: rect.left + rect.width, bottom: rect.top + rect.height }
  }
  /** Every element under this one, in the order of the document. */
  all(): El[] {
    return this.children.flatMap((child) => [child, ...child.all()])
  }
  querySelectorAll(selector: string): El[] {
    return this.all().filter((el) => selector.split(',').some((one) => matches(el, one.trim().split(/\s+/), this)))
  }
  querySelector(selector: string): El | null {
    return this.querySelectorAll(selector)[0] ?? null
  }
}

function matchesSimple(el: El, simple: string): boolean {
  const parts = /^([a-z*]*)((?:\[[^\]]+\])*)$/i.exec(simple)
  if (!parts) throw new Error(`The test page does not know the selector "${simple}".`)
  const tag = parts[1] ?? ''
  if (tag !== '' && tag !== '*' && tag.toLowerCase() !== el.tag.toLowerCase()) return false
  for (const [, name, equals, , value] of (parts[2] ?? '').matchAll(/\[([^\]=]+)(=("?)([^\]"]*)\3)?\]/g)) {
    const held = el.getAttribute(name as string)
    if (held === null || (equals !== undefined && held !== value)) return false
  }
  return true
}

/** `chain` is "a b c": the element is c, inside a b, inside an a, all of them under `root`. */
function matches(el: El, chain: string[], root: El): boolean {
  if (!matchesSimple(el, chain[chain.length - 1] as string)) return false
  let rest = chain.length - 2
  for (let up = el.parentElement; rest >= 0 && up !== null && up !== root; up = up.parentElement) if (matchesSimple(up, chain[rest] as string)) rest -= 1
  return rest < 0
}

/** A page: its elements, its address, and the window the scripts see. */
export class MiniPage {
  readonly document: El
  readonly window: Record<string, unknown> = {}
  url: URL
  constructor(address: string, body: El[], readonly size = { width: 1000, height: 700 }) {
    this.url = new URL(address)
    this.document = new El('#document', {}, body)
  }
  /** Runs a script of the application in this page and gives back what it answered. */
  run<T>(script: string): T {
    const window = Object.assign(this.window, { innerWidth: this.size.width, innerHeight: this.size.height })
    return runInNewContext(script, {
      document: this.document,
      window,
      location: { href: this.url.href, pathname: this.url.pathname, host: this.url.host },
      URL,
      getComputedStyle: (el: El) => ({ overflowY: el.spec.overflowY ?? 'visible' })
    }) as T
  }
  byRef(ref: string): El | null {
    return this.document.all().find((el) => el.getAttribute('data-ppd-ref') === ref) ?? null
  }
}
