// The set-up the tests of the tools of a watch mission share: a list page of a site and a toolbox over it. Not imported by production code.

import { ControlledSession } from '../browser-session'
import type { PageStep, PageStepResult } from '../ports'
import { FakeClock, FakePage } from '../testing/fakes'
import { TicketAuthority } from '../tickets'
import { BrowserToolbox, type ToolboxDeps } from './toolbox'
import type { WatchItem } from './watch'

export interface Item {
  ref: string
  role: string
  name: string
  to?: string
  href?: string
}

export const LIST = 'https://www.instagram.com/explore/search/keyword/?q=astrology'
export const POST = 'https://www.instagram.com/p/Abc123/?igsh=xyz'

/** A list page that behaves like a site: it has posts, a Follow button and links that lead away. */
class ListPage extends FakePage {
  items: Item[] = [
    { ref: 'e1', role: 'link', name: 'A post about natal charts', to: '/p/Abc123/', href: POST },
    { ref: 'e2', role: 'button', name: 'Follow' },
    { ref: 'e3', role: 'link', name: 'Elsewhere', to: 'evil.example', href: 'https://evil.example/p/1' },
    { ref: 'e4', role: 'link', name: 'Click me', href: 'javascript:alert(1)' },
    { ref: 'e5', role: 'link', name: 'Log out', to: '/accounts/logout/', href: 'https://www.instagram.com/accounts/logout/' },
    { ref: 'e6', role: 'input:text', name: 'Search' },
    { ref: 'e7', role: 'link', name: 'Another post', to: '/reel/Zz9/', href: 'https://www.instagram.com/reel/Zz9/' },
    { ref: 'e8', role: 'link', name: 'No address' },
    { ref: 'e9', role: 'link', name: 'Insecure', to: '/p/Http1/', href: 'http://www.instagram.com/p/Http1/' },
    { ref: 'e10', role: 'link', name: 'Another site of the platform', to: 'help.instagram.com', href: 'https://help.instagram.com/x' },
    { ref: 'e11', role: 'link', name: 'Mail', href: 'mailto:a@b.c' }
  ]
  humanCheck = ''
  pictures: { src: string; alt: string; width: number; height: number; offscreen?: boolean }[] = []
  stats: { href: string; replies: number | null; score: number | null }[] = []
  post: { href: string; text: string } | null = null
  override async read<T>(script: string): Promise<T> {
    this.log.push(`read ${script.slice(0, 40)}`)
    if (script.includes('agent-snapshot')) return { url: this.currentUrl, title: 'Page', text: 'Some posts', alerts: [], humanCheck: this.humanCheck, elements: this.items.map((i) => ({ ...i })), pictures: this.pictures, stats: this.stats, ...(this.post ? { post: this.post } : {}) } as T
    return undefined as T
  }
  override async pageStep(step: PageStep, hosts: string[]): Promise<PageStepResult> {
    this.steps.push({ step, hosts })
    this.log.push(`pageStep ${step.do}`)
    return { status: 'done', detail: 'ok' }
  }
}

/** The record of a watch: what it was given is kept for the test, and an address it already has is known, not stored again. */
function keeper(now: () => number) {
  const recorded: WatchItem[] = []
  const known = new Set<string>()
  const numbers: { url: string; replies: number | null; score: number | null }[][] = []
  const bodies: { url: string; text: string }[] = []
  const isNew = (item: WatchItem): boolean => {
    if (known.has(item.url)) return false
    known.add(item.url)
    return true
  }
  const watch: ToolboxDeps['watch'] = {
    places: ['https://www.instagram.com/brand/', LIST],
    record: (items) => {
      const fresh = items.filter(isNew)
      recorded.push(...fresh)
      return { stored: fresh.length, known: items.length - fresh.length }
    },
    recordStats: (stats) => numbers.push(stats),
    recordBody: (body) => bodies.push(body),
    maxFindings: 60,
    minGapMs: 2000,
    now
  }
  return { watch, recorded, known, numbers, bodies }
}

export function setup(over: Partial<ToolboxDeps> = {}, shared: { time?: { now: number }; sleeps?: number[] } = {}) {
  const page = new ListPage()
  page.currentUrl = LIST
  const clock = new FakeClock()
  const session = new ControlledSession('acc', async () => page, new TicketAuthority(clock))
  const time = shared.time ?? { now: 10_000 }
  const sleeps = shared.sleeps ?? []
  const reports: { status: string; reason: string }[] = []
  const said: string[] = []
  const { watch, ...kept } = keeper(() => time.now)
  const toolbox = new BrowserToolbox({
    withPage: (work) => session.withAgentControl('watch', work),
    hosts: ['instagram.com'],
    values: {},
    sleep: async (ms) => {
      sleeps.push(ms)
      time.now += ms
    },
    say: (line) => said.push(line),
    ask: async () => 'done',
    note: () => undefined,
    report: (result) => reports.push(result),
    askWaitMs: 20,
    watch,
    ...over
  })
  return { page, session, toolbox, time, sleeps, reports, said, ...kept }
}

export type Setup = ReturnType<typeof setup>
export const look = (t: Setup) => t.toolbox.call('browser_snapshot', {})
export const open = (t: Setup, args: Record<string, unknown>) => t.toolbox.call('watch_open', args)
export const record = (t: Setup, items: unknown) => t.toolbox.call('watch_record', { items })
export const post = (over: Record<string, unknown> = {}) => ({ url: 'https://www.instagram.com/p/Abc123/', title: 'A post about natal charts', author: 'someone', label: 'notice', relation: 'Astrology fans talk about birth charts.', ...over })
/** What the AI says when it opened a post worth a reply and read the thread. */
export const READ = { about: 'The author asks how to read the houses of a natal chart.', thread: 'Two commenters link calculators; nobody explains the houses.', reply_to: 'The author: the question is still open.', comment: 'Houses divide the sky by the time and place of birth.' }
export const gotos = (t: Setup): string[] => t.page.log.filter((line) => line.startsWith('goto ')).map((line) => line.slice(5))
/** Nothing was clicked, typed, chosen or run on the page. */
export const untouched = (t: Setup): boolean => t.page.steps.length === 0 && !t.page.log.some((line) => /^(click|fill|upload|pageStep (click|type|select|key|upload))/.test(line))
