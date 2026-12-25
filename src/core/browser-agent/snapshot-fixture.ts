// The set-up of the tests of the snapshot script: a page made of plain descriptions, and the real script run on it. Not imported by production code.

import { runInNewContext } from 'node:vm'
import { parseSnapshot, snapshotScript, type PageSnapshot } from './snapshot'

// A tiny DOM, enough to run the real script and see what it reports.
export interface NodeSpec {
  tag: string
  attrs?: Record<string, string>
  text?: string
  value?: string
  checked?: boolean
  disabled?: boolean
  required?: boolean
  options?: string[]
  rect?: { width: number; height: number }
  /** Where the top of the element is in the window (default: near the top, on the screen). The window is 700 high. */
  top?: number
  style?: Record<string, string>
  placeholder?: string
  label?: string
  src?: string
  editable?: boolean
  /** The `type` property of a button, and whether it sits in a form (a browser answers `submit` for a button without a type). */
  buttonType?: string
  inForm?: boolean
  /** What the element sits in, nearest first. Two elements that name the same `key` sit in the same element. */
  within?: { tag: string; attrs?: Record<string, string>; key?: string; heading?: string }[]
  /** A heading this container holds (what `querySelector('h1,h2,...')` finds in it). */
  heading?: string
  /** Optional inner icon/image child matched by `querySelector` when computing the accessible name of an icon-only control. */
  inner?: { selector: string; attrs?: Record<string, string>; textContent?: string }[]
}

class FakeNode {
  /** The containers of one page by key, so that two elements can sit in one form. */
  static shared = new Map<string, FakeNode>()
  readonly attributes = new Map<string, string>()
  readonly nodeType = 1
  readonly shadowRoot = null
  parentElement: FakeNode | null = null
  style: Record<string, string>
  constructor(readonly spec: NodeSpec) {
    this.style = spec.style ?? {}
    for (const [k, v] of Object.entries(spec.attrs ?? {})) this.attributes.set(k, v)
    if (spec.src) this.attributes.set('src', spec.src)
    this.parentElement = FakeNode.chain(spec.within ?? [])
  }
  /** The outermost-last chain of containers as one element: the nearest one, whose own parent is the next, and so on. */
  private static chain(within: NonNullable<NodeSpec['within']>): FakeNode | null {
    const [nearest, ...rest] = within
    if (!nearest) return null
    let node = nearest.key ? FakeNode.shared.get(nearest.key) : undefined
    if (!node) {
      node = new FakeNode({ tag: nearest.tag, attrs: nearest.attrs, heading: nearest.heading, within: rest })
      if (nearest.key) FakeNode.shared.set(nearest.key, node)
    }
    return node
  }
  get tagName(): string { return this.spec.tag.toUpperCase() }
  get innerText(): string { return this.spec.text ?? '' }
  get value(): string { return this.spec.value ?? '' }
  get checked(): boolean { return this.spec.checked ?? false }
  get disabled(): boolean { return this.spec.disabled ?? false }
  get required(): boolean { return this.spec.required ?? false }
  get placeholder(): string { return this.spec.placeholder ?? '' }
  get isContentEditable(): boolean { return this.spec.editable ?? false }
  get type(): string { return this.spec.buttonType ?? 'submit' }
  get form(): object | null { return this.spec.inForm ? {} : null }
  get title(): string { return '' }
  get name(): string { return '' }
  get labels(): { innerText: string }[] | null { return this.spec.label ? [{ innerText: this.spec.label }] : null }
  get options(): { textContent: string; value: string }[] { return (this.spec.options ?? []).map((o) => ({ textContent: o, value: o })) }
  get selectedIndex(): number { return 0 }
  getAttribute(name: string): string | null { return this.attributes.get(name) ?? null }
  setAttribute(name: string, value: string): void { this.attributes.set(name, value) }
  getBoundingClientRect(): { width: number; height: number; top: number; bottom: number; left: number; right: number } {
    const size = this.spec.rect ?? { width: 200, height: 30 }
    const top = this.spec.top ?? 10
    return { ...size, top, bottom: top + size.height, left: 10, right: 10 + size.width }
  }
  closest(): null { return null }
  /** Only what the script asks: a tag, or [role=x], from a comma-separated list. */
  matches(selector: string): boolean {
    return selector.split(',').some((part) => {
      const role = /^\[role=(\w+)\]$/.exec(part.trim())
      return role ? this.getAttribute('role') === role[1] : part.trim().toLowerCase() === this.spec.tag.toLowerCase()
    })
  }
  querySelector(selector: string): { innerText?: string; textContent?: string; getAttribute?: (name: string) => string | null } | null {
    if (this.spec.inner) {
      const hit = this.spec.inner.find((child) => selector.includes(child.selector))
      if (hit) {
        return {
          textContent: hit.textContent ?? '',
          getAttribute: (name: string) => hit.attrs?.[name] ?? null
        }
      }
    }
    if (selector.includes('h1') && this.spec.heading) return { innerText: this.spec.heading }
    return null
  }
  contains(other: FakeNode): boolean {
    for (let n: FakeNode | null = other; n; n = n.parentElement) if (n === this) return true
    return false
  }
}

export function runSnapshot(page: { interactive?: NodeSpec[]; alerts?: NodeSpec[]; frames?: NodeSpec[]; body?: string }): PageSnapshot {
  FakeNode.shared = new Map()
  const interactive = (page.interactive ?? []).map((s) => new FakeNode(s))
  const alerts = (page.alerts ?? []).map((s) => new FakeNode(s))
  const frames = (page.frames ?? []).map((s) => new FakeNode(s))
  const document = {
    title: ' Facebook ',
    body: { innerText: page.body ?? 'Get started on Facebook' },
    getElementById: () => null,
    querySelectorAll: (selector: string) =>
      selector === '*' ? [] : selector.startsWith('a[href]') ? interactive : selector.includes('role=alert') ? alerts : selector === 'iframe' ? frames : selector.includes('role=dialog') ? [...FakeNode.shared.values()].filter((n) => n.getAttribute('role') === 'dialog') : []
  }
  const getComputedStyle = (el: FakeNode) => ({ display: 'block', visibility: 'visible', opacity: '1', ...el.style })
  const raw = runInNewContext(snapshotScript(), { document, getComputedStyle, location: { href: 'https://www.facebook.com/r.php?x=1', host: 'www.facebook.com' }, window: { innerWidth: 1000, innerHeight: 700 }, URL })
  const parsed = parseSnapshot(raw)
  if (!parsed) throw new Error('the script returned nothing usable')
  return parsed
}
