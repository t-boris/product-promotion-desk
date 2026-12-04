// The one press of a followers reading on Instagram, made by the application: only on the account's own profile, only on the count of followers,
// once, and the list counts as opened only when the application sees it. Each case is a page written by hand, and the real scripts run in it.
import { describe, expect, it } from 'vitest'
import type { BrowserPage, PageStep, PageStepResult } from '../ports'
import { El, MiniPage } from '../testing/mini-dom'
import { followersControlScript, followersOpenedScript, openFollowersList } from './followers-press'

const HOSTS = ['instagram.com']
const OWN = 'https://www.instagram.com/Brand_Account/'

const count = (label: string, over: { href?: string; role?: string } = {}): El =>
  new El('li', {}, [new El('a', { attrs: { role: over.role ?? 'link', tabindex: '0', ...(over.href ? { href: over.href } : {}) }, text: label })])
/** A profile as Instagram draws it: a header in the main part with the three counts, the middle one being the followers. */
const profile = (counts: El[], more: El[] = []): El[] => [
  new El('nav', {}, [new El('a', { attrs: { href: '/' }, text: 'Home' }), new El('a', { attrs: { href: '/direct/inbox/' }, text: 'Messages' })]),
  new El('main', {}, [new El('header', {}, [new El('h2', { text: 'brand_account' }), new El('button', { text: 'Edit profile' }), new El('ul', {}, counts), ...more]), new El('a', { attrs: { href: '/p/Abc/' }, text: 'A post' })])
]
/** The counts in the account's language (Spanish here): the words say nothing to the application, the places do. */
const spanish = (): El[] => [count('12 publicaciones', { role: 'none' }), count('1.234 seguidores'), count('87 seguidos')]

/** The page as the press function meets it: the scripts run in it, and a click is the browser's own press on the labelled element. */
class Site {
  readonly pressed: El[] = []
  reads = 0
  slept = 0
  constructor(
    readonly dom: MiniPage,
    /** What the site does when an element is pressed. */
    private readonly onPress: (el: El, site: Site) => void = () => undefined
  ) {}
  /** Draws something before a look, when a test says (a header that comes late). */
  beforeRead: ((n: number) => void) | null = null
  readonly page = {
    read: async <T>(script: string): Promise<T> => {
      this.reads += 1
      this.beforeRead?.(this.reads)
      return this.dom.run<T>(script)
    },
    pageStep: async (step: PageStep, hosts: string[]): Promise<PageStepResult> => {
      expect(hosts).toEqual(HOSTS)
      if (step.do !== 'click') throw new Error(`Only a click is expected here, not ${step.do}.`)
      const el = this.dom.byRef(step.ref)
      if (!el) return { status: 'not_found', detail: 'gone' }
      this.pressed.push(el)
      this.onPress(el, this)
      return { status: 'done', detail: 'clicked' }
    }
  } as unknown as BrowserPage
  open(handle = 'brand_account') {
    return openFollowersList(this.page, { handle, hosts: HOSTS, sleep: async (ms) => void (this.slept += ms) })
  }
}
const opensDialog = (el: El, site: Site): void => void site.dom.document.append(new El('div', { attrs: { role: 'dialog' } }, [new El('a', { attrs: { href: '/ann/' }, text: 'ann' })]))

describe('the count of followers on the account\'s own profile', () => {
  it('is pressed once where it stands, the second of the three counts, whatever language names it; the dialog that opens is the list', async () => {
    const site = new Site(new MiniPage(OWN, profile(spanish())), opensDialog)
    expect(await site.open()).toEqual({ opened: true, by: 'place' })
    expect(site.pressed.map((el) => el.innerText)).toEqual(['1.234 seguidores'])
  })

  it('is told by its address where the site gives one, and the list\'s own address counts as the list', async () => {
    const counts = [count('12 posts', { role: 'none' }), count('1,234 followers', { href: '/brand_account/followers/' }), count('87 following', { href: '/brand_account/following/' })]
    const site = new Site(new MiniPage(OWN, profile(counts)), (_el, s) => void (s.dom.url = new URL('https://www.instagram.com/brand_account/followers/')))
    expect(await site.open()).toEqual({ opened: true, by: 'address' })
    expect(site.pressed.map((el) => el.getAttribute('href'))).toEqual(['/brand_account/followers/'])
  })

  it('is told by the English words when the header has no list of three counts', async () => {
    const header = new El('header', {}, [new El('button', { text: 'Edit profile' }), new El('div', { attrs: { role: 'button' }, text: '1,234 followers' }), new El('div', { attrs: { role: 'button' }, text: '87 following' })])
    const site = new Site(new MiniPage(OWN, [new El('main', {}, [header])]), opensDialog)
    expect(await site.open()).toEqual({ opened: true, by: 'words' })
    expect(site.pressed.map((el) => el.innerText)).toEqual(['1,234 followers'])
  })

  it('is waited for while the header is still being drawn, and still pressed once', async () => {
    const main = new El('main')
    const site = new Site(new MiniPage(OWN, [main]), opensDialog)
    site.beforeRead = (n) => {
      if (n === 3) main.append(new El('header', {}, [new El('ul', {}, spanish())]))
    }
    expect(await site.open()).toEqual({ opened: true, by: 'place' })
    expect(site.pressed).toHaveLength(1)
  })
})

describe('nothing is pressed', () => {
  it('on another profile: the address must be the account\'s own name', async () => {
    for (const address of ['https://www.instagram.com/a_competitor/', 'https://www.instagram.com/accounts/login/?next=%2Fbrand_account%2F', 'https://www.instagram.com/brand_account/following/', 'https://www.instagram.com/']) {
      const site = new Site(new MiniPage(address, profile(spanish())), opensDialog)
      expect(await site.open()).toEqual({ opened: false, reason: 'not_own_profile' })
      expect(site.pressed).toEqual([])
      // Refused at the first look: a page that is not the own profile is not waited on.
      expect(site.reads).toBe(1)
    }
  })

  it('when the header shows no count of followers: the problem is said and nothing else is tried', async () => {
    const site = new Site(new MiniPage(OWN, [new El('main', {}, [new El('header', {}, [new El('h2', { text: 'brand_account' }), new El('button', { text: 'Edit profile' }), new El('a', { attrs: { href: '/brand_account/tagged/' }, text: '5 tagged' })])])]), opensDialog)
    expect(await site.open()).toEqual({ opened: false, reason: 'no_control' })
    expect(site.pressed).toEqual([])
  })

  it('when something is open over the profile already: a dialog seen after a press would prove nothing', async () => {
    const site = new Site(new MiniPage(OWN, [...profile(spanish()), new El('div', { attrs: { role: 'dialog' } }, [new El('button', { text: 'Not now' })])]), opensDialog)
    expect(await site.open()).toEqual({ opened: false, reason: 'dialog_in_the_way' })
    expect(site.pressed).toEqual([])
  })

  it('on a guess: two lists of three counts, a middle count that leads elsewhere, a count that is not drawn, counts outside the header', async () => {
    const pages: El[][] = [
      profile(spanish(), [new El('ul', {}, spanish())]),
      profile([count('12 posts'), count('1,234 followers', { href: '/explore/people/' }), count('87 following')]),
      profile([count('12 posts'), new El('li', {}, [new El('a', { attrs: { role: 'link' }, text: '1,234 followers', hidden: true })]), count('87 following')]),
      profile([count('posts'), count('followers'), count('following')]),
      [new El('main', {}, [new El('header', {}, [new El('h2', { text: 'brand_account' })]), new El('ul', {}, spanish())])]
    ]
    for (const body of pages) {
      const site = new Site(new MiniPage(OWN, body), opensDialog)
      expect(await site.open()).toEqual({ opened: false, reason: 'no_control' })
      expect(site.pressed).toEqual([])
    }
  })
})

describe('a press that opened nothing', () => {
  it('is said as that, after one press and no second one', async () => {
    const site = new Site(new MiniPage(OWN, profile(spanish())))
    expect(await site.open()).toEqual({ opened: false, reason: 'not_opened' })
    expect(site.pressed).toHaveLength(1)
  })

  it('is not taken for a list because the page went somewhere else', async () => {
    const site = new Site(new MiniPage(OWN, profile(spanish())), (_el, s) => void (s.dom.url = new URL('https://www.instagram.com/brand_account/following/')))
    expect(await site.open()).toEqual({ opened: false, reason: 'not_opened' })
    expect(site.pressed).toHaveLength(1)
  })

  it('says nothing was found when the control left the page before the press reached it', async () => {
    const site = new Site(new MiniPage(OWN, profile(spanish())))
    const real = site.page.pageStep.bind(site.page)
    let asked = 0
    ;(site.page as { pageStep: BrowserPage['pageStep'] }).pageStep = async (step, hosts) => {
      asked += 1
      expect(await real(step, hosts)).toMatchObject({ status: 'done' })
      return { status: 'not_found', detail: 'gone' }
    }
    expect(await site.open()).toEqual({ opened: false, reason: 'no_control' })
    expect(asked).toBe(1)
  })
})

describe('the two scripts', () => {
  it('label the control like a snapshot element and press nothing themselves; the look for the list only reads', () => {
    const dom = new MiniPage(OWN, profile(spanish()))
    dom.window.__ppdRefCounter = 41
    expect(dom.run(followersControlScript('brand_account'))).toEqual({ ok: true, ref: 'e42', by: 'place' })
    expect(dom.byRef('e42')?.innerText).toBe('1.234 seguidores')
    // Asked again, it names the same element by the same label.
    expect(dom.run(followersControlScript('brand_account'))).toEqual({ ok: true, ref: 'e42', by: 'place' })
    expect(dom.run(followersOpenedScript('brand_account'))).toEqual({ ok: false })
    for (const script of [followersControlScript('brand_account'), followersOpenedScript('brand_account')]) expect(script).not.toMatch(/\.click\(|dispatchEvent|\.submit\(|location\.(?:href|assign|replace)\s*[=(]|fetch\(|XMLHttpRequest/)
  })

  it('carry the handle as data: a name cannot write itself into the script', () => {
    const script = followersControlScript('x"; alert(1); "')
    expect(script).toContain(JSON.stringify('x"; alert(1); "'))
    expect(new MiniPage(OWN, profile(spanish())).run(script)).toEqual({ ok: false, reason: 'not_own_profile' })
  })
})
