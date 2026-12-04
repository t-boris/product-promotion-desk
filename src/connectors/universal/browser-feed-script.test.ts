// The feed verify script is run here against a small stand-in of the page's DOM (the project has no DOM library): the shape of a Facebook Page's
// timeline as it was read on the owner's Page on 2026-12-04. Its loading shimmers are role="article" and stay empty; a post that loaded carries
// neither role="article" nor aria-posinset, and its text sits in a block marked data-ad-rendering-role="story_message".

import { runInNewContext } from 'node:vm'
import { describe, expect, it } from 'vitest'
import { browserFeedVerifyScript, postNeedles, type BrowserFeedProbe } from './browser-verify'

type Attrs = Record<string, string>

/** One element of the stand-in DOM: what the script reads of it (attributes, text, size, ancestry) and the selectors it asks with. */
class El {
  readonly nodeType = 1
  parentElement: El | null = null
  readonly tagName: string
  constructor(
    tag: string,
    private readonly attrs: Attrs = {},
    private readonly own = '',
    readonly children: El[] = [],
    private readonly height = 120
  ) {
    this.tagName = tag.toUpperCase()
    for (const child of children) child.parentElement = this
  }
  get innerText(): string {
    return [this.own, ...this.children.map((c) => c.innerText)].filter((t) => t !== '').join('\n')
  }
  get attributes(): { name: string; value: string }[] {
    return Object.entries(this.attrs).map(([name, value]) => ({ name, value }))
  }
  getAttribute(name: string): string | null {
    return this.attrs[name] ?? null
  }
  getBoundingClientRect(): { width: number; height: number; top: number } {
    return { width: 500, height: this.height, top: 0 }
  }
  private descendants(): El[] {
    return this.children.flatMap((c) => [c, ...c.descendants()])
  }
  querySelectorAll(selector: string): El[] {
    return this.descendants().filter((e) => e.matches(selector))
  }
  querySelector(selector: string): El | null {
    return this.querySelectorAll(selector)[0] ?? null
  }
  closest(selector: string): El | null {
    return this.matches(selector) ? this : (this.parentElement?.closest(selector) ?? null)
  }
  contains(other: El): boolean {
    for (let n: El | null = other; n; n = n.parentElement) if (n === this) return true
    return false
  }
  /** Simple selectors joined by commas: a tag, [name], [name=value] or [name="value"], one after another. */
  matches(selector: string): boolean {
    return selector.split(',').some((one) => {
      const m = /^\s*([a-z]*)((?:\[[^\]]+\])*)\s*$/i.exec(one)
      if (!m) throw new Error(`The stand-in DOM does not read the selector ${one}`)
      if (m[1] && m[1].toUpperCase() !== this.tagName) return false
      return [...m[2].matchAll(/\[([^=\]]+)(?:=("?)([^"\]]*)\2)?\]/g)].every(([, name, , value]) => {
        const have = this.attrs[name]
        return have !== undefined && (value === undefined || have === value)
      })
    })
  }
}

const shimmer = (): El => new El('div', { role: 'article' }, '', [new El('div', { 'data-visualcompletion': 'loading-state' })], 286)
const post = (text: string): El =>
  new El('div', { 'data-virtualized': 'false' }, '', [
    new El('div', {}, 'Boris Marenko\nPublished by Vivaa Cofounder'),
    new El('div', { 'data-ad-rendering-role': 'story_message' }, '', [new El('div', { 'data-ad-preview': 'message' }, text)]),
    new El('a', { href: '/photo/?fbid=122103502119562501&set=pb.61596875050054' }, '')
  ])

function run(main: El[], approved: string): BrowserFeedProbe {
  const body = new El('body', {}, 'Manage Page\nBoris Marenko\nWhat\'s on your mind?\nPosts\nFilters\nManage posts', [new El('div', { role: 'main' }, '', main)])
  const context = {
    document: { body, querySelectorAll: (s: string) => body.querySelectorAll(s), querySelector: (s: string) => body.querySelector(s), getElementById: () => null },
    getComputedStyle: () => ({ display: 'block', visibility: 'visible', opacity: '1' }),
    location: { href: 'https://www.facebook.com/profile.php?id=61596875050054' },
    URL
  }
  const needles = postNeedles({ title: null, text: approved })
  return runInNewContext(browserFeedVerifyScript(needles), context) as BrowserFeedProbe
}

const APPROVED = 'Bachelorette party in Miami, minus the shared spreadsheet for twenty people.\n\nMaid of honor? You know the drill.'

describe('the feed verify script on a Facebook Page timeline', () => {
  it('reads a timeline of shimmers only as not loaded yet', () => {
    expect(run([shimmer(), shimmer()], APPROVED)).toMatchObject({ articleCount: 2, loadedArticleCount: 0, hits: [] })
  })

  it('counts posts that loaded without role="article" by their text blocks, so a timeline without the approved post reads as loaded', () => {
    const probe = run([post('Picture it: Miami lights on the water, the boat slowing down, and one quiet question.'), post('Picture it: a small backyard in Miami, ten kids in paper dino crowns.')], APPROVED)
    expect(probe).toMatchObject({ articleCount: 0, loadedArticleCount: 2, hits: [] })
  })

  it('finds the approved post among them, with its link', () => {
    const probe = run([post(APPROVED), post('Picture it: Miami lights on the water, the boat slowing down, and one quiet question.')], APPROVED)
    expect(probe.loadedArticleCount).toBeGreaterThan(0)
    expect(probe.hits).toHaveLength(1)
    expect(probe.hits[0]?.permalink).toContain('/photo/?fbid=122103502119562501')
  })

  it('does not count a text block of a dialog (the composer\'s preview) as a post', () => {
    const dialog = new El('div', { role: 'dialog' }, '', [post(APPROVED)])
    expect(run([shimmer(), dialog], APPROVED)).toMatchObject({ loadedArticleCount: 0, hits: [] })
  })
})
