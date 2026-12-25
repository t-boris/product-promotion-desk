// A reading of people (who follows the account, who liked a post): the watch mission's reading tools with people_record in place of watch_record.
// Nothing can be clicked or typed; a person is recorded only by a profile link a snapshot showed; the end of a list is the application's own sight.
import { describe, expect, it } from 'vitest'
import { ControlledSession } from '../browser-session'
import type { PageStep, PageStepResult } from '../ports'
import { FakeClock, FakePage } from '../testing/fakes'
import { TicketAuthority } from '../tickets'
import type { PeopleBatch, PeopleSetup } from './audience'
import type { FollowersPressOutcome } from './followers-press'
import { BrowserToolbox } from './toolbox'

interface Item {
  ref: string
  role: string
  name: string
  href?: string
}

const PROFILE = 'https://www.instagram.com/brand/'
const FOLLOWERS = 'https://www.instagram.com/brand/followers/'
const POST = 'https://www.instagram.com/p/Abc123/'
const person = (n: number): Item => ({ ref: `e${n + 10}`, role: 'link', name: `user${n}`, href: `https://www.instagram.com/user${n}/` })

class PeoplePage extends FakePage {
  items: Item[] = []
  box: { top: number; max: number } | null = null
  scroll: { top: number; max: number } | undefined = undefined
  post: { href: string; text: string } | null = null
  scripts: string[] = []
  /** What a scroll does to the page, when a test says. */
  onScroll: (() => void) | null = null
  /** What the look for the count of followers answers, whether a press on it opens the list, and whether the list is open. */
  control: { ok: boolean; ref?: string; by?: string; reason?: string } = { ok: false, reason: 'no_control' }
  pressOpens = true
  listOpen = false
  override async read<T>(script: string): Promise<T> {
    this.scripts.push(script)
    // The application's own press for the list of followers: what it finds on the profile, and whether a list is seen afterwards.
    if (script.includes('followers-control')) return this.control as T
    if (script.includes('followers-opened')) return { ok: this.listOpen } as T
    if (script.includes('agent-snapshot')) return { url: this.currentUrl, title: 'Page', text: 'People', alerts: [], humanCheck: '', elements: this.items.map((i) => ({ ...i })), box: this.box, scroll: this.scroll, ...(this.post ? { post: this.post } : {}) } as T
    return undefined as T
  }
  override async pageStep(step: PageStep, hosts: string[]): Promise<PageStepResult> {
    this.steps.push({ step, hosts })
    if (step.do === 'scroll') this.onScroll?.()
    if (step.do === 'click' && this.pressOpens) this.listOpen = true
    return { status: 'done', detail: 'ok' }
  }
}

function setup(kind: 'followers' | 'likers', posts = 0, listPress?: { place: number; handle: string; done: (outcome: FollowersPressOutcome) => void }) {
  const page = new PeoplePage()
  page.currentUrl = PROFILE
  const session = new ControlledSession('acc', async () => page, new TicketAuthority(new FakeClock()))
  const time = { now: 10_000 }
  const batches: PeopleBatch[] = []
  const record = (batch: PeopleBatch): { stored: number } => {
    batches.push(batch)
    return { stored: batch.people.length }
  }
  const people: PeopleSetup = { kind, platform: 'instagram', posts, record, ...(listPress ? { listPress } : {}) }
  const toolbox = new BrowserToolbox({
    withPage: (work) => session.withAgentControl('watch', work),
    hosts: ['instagram.com'],
    values: {},
    sleep: async (ms) => void (time.now += ms),
    say: () => undefined,
    ask: async () => 'done',
    note: () => undefined,
    report: () => undefined,
    watch: {
      places: [PROFILE, POST],
      record: () => ({ stored: 0, known: 0 }),
      maxFindings: 60,
      minGapMs: 2000,
      now: () => time.now,
      people
    }
  })
  const call = (name: string, args: Record<string, unknown> = {}) => toolbox.call(name, args)
  return { page, toolbox, batches, call }
}

describe('the tools of a reading of people', () => {
  it('are the watch mission\'s reading tools with people_record, and nothing that clicks, types or runs', async () => {
    const t = setup('followers')
    expect(t.toolbox.tools.map((tool) => tool.name)).toEqual(['browser_snapshot', 'browser_scroll', 'watch_open', 'watch_back', 'people_record', 'report_result'])
    for (const name of ['browser_click', 'browser_type', 'browser_press_key', 'browser_evaluate', 'browser_select', 'browser_upload', 'browser_navigate', 'ask_owner', 'watch_record', 'numbers_record']) {
      expect((await t.call(name, { ref: 'e1', value: 'x', key: 'Enter', script: '1', url: PROFILE, question: '?' })).isError).toBe(true)
    }
    expect(t.page.steps).toEqual([])
    expect(t.page.log.some((line) => /^(click|fill|upload)/.test(line))).toBe(false)
  })

  it('asks for post only in a reading of likes', () => {
    const schema = (kind: 'followers' | 'likers') => setup(kind, 2).toolbox.tools.find((tool) => tool.name === 'people_record')?.inputSchema as { properties: Record<string, unknown>; required: string[] }
    expect(Object.keys(schema('followers').properties)).toEqual(['people', 'end'])
    expect(schema('likers').required).toEqual(['people', 'post'])
  })

  it('cannot be a numbers look as well', () => {
    expect(() => new BrowserToolbox({ withPage: async () => { throw new Error('no page') }, hosts: [], values: {}, sleep: async () => undefined, say: () => undefined, ask: async () => '', note: () => undefined, report: () => undefined, watch: { places: [], record: () => ({ stored: 0, known: 0 }), maxFindings: 1, minGapMs: 0, numbers: { posts: 1, record: () => ({ stored: 0 }) }, people: { kind: 'followers', platform: 'instagram', posts: 0, record: () => ({ stored: 0 }) } } })).toThrow(/never both/)
  })

  it('opens the list by its link with a goto, and looks at it as a list: more links, and the scroll state of the dialog\'s own box', async () => {
    const t = setup('followers')
    t.page.items = [{ ref: 'e1', role: 'link', name: '1,234 followers', href: FOLLOWERS }, { ref: 'e2', role: 'button', name: 'Follow' }]
    await t.call('browser_snapshot')
    expect((await t.call('watch_open', { ref: 'e2' })).isError).toBe(true)
    expect((await t.call('watch_open', { ref: 'e1' })).isError).toBeFalsy()
    expect(t.page.log).toContain(`goto ${FOLLOWERS}`)
    expect(t.page.steps).toEqual([])
    t.page.box = { top: 300, max: 1200 }
    t.page.scroll = { top: 0, max: 0 }
    const seen = await t.call('browser_snapshot')
    expect(seen.text).toContain('A dialog is open and its list is 25% of the way down. There is more above and below.')
    // The look is asked for as a look at a list (the script that lists more links and reads the dialog's box).
    expect(t.page.scripts.at(-1)).toContain('++links > 120')
    t.page.box = { top: 1200, max: 1200 }
    expect((await t.call('browser_snapshot')).text).toContain('A dialog is open and its list is at the bottom.')
    t.page.box = { top: 0, max: 0 }
    expect((await t.call('browser_snapshot')).text).toContain('what it lists fits in it')
  })
})

describe('people_record', () => {
  it('keeps the people whose links the snapshots showed, by who the link stands for, and refuses the rest', async () => {
    const t = setup('followers')
    t.page.items = [person(1), person(2)]
    await t.call('browser_snapshot')
    const out = await t.call('people_record', { people: [{ name: 'Anything', profileUrl: 'https://www.instagram.com/user1/' }, { name: 'ghost', profileUrl: 'https://www.instagram.com/ghost/' }, { name: 'away', profileUrl: 'https://evil.example/user2/' }] })
    expect(out.isError).toBeFalsy()
    expect(out.text).toContain('Recorded 1 person.')
    expect(out.text).toContain('Person 2: no browser_snapshot of this mission listed a link to that profile')
    expect(t.batches).toEqual([{ people: [{ handle: 'user1', profileUrl: 'https://www.instagram.com/user1/' }], post: null, end: false, pages: [] }])
    // A person shown on an earlier screen of this mission can still be recorded after the list moved on.
    t.page.items = [person(3)]
    await t.call('browser_snapshot')
    await t.call('people_record', { people: [{ profileUrl: 'https://www.instagram.com/user2/' }, { profileUrl: 'https://www.instagram.com/user3/' }] })
    expect(t.batches[1]?.people.map((p) => p.handle)).toEqual(['user2', 'user3'])
  })

  it('fails the call when nobody in it could be kept', async () => {
    const t = setup('followers')
    const out = await t.call('people_record', { people: [{ name: 'ghost', profileUrl: 'https://www.instagram.com/ghost/' }] })
    expect(out.isError).toBe(true)
    expect(t.batches).toEqual([])
  })

  it('still works after the last call of the allowance', async () => {
    const t = setup('followers')
    const limited = new BrowserToolbox({ ...(t.toolbox as unknown as { deps: ConstructorParameters<typeof BrowserToolbox>[0] }).deps, maxCalls: 1 })
    t.page.items = [person(1)]
    await limited.call('browser_snapshot', {})
    expect((await limited.call('browser_scroll', { direction: 'down' })).text).toContain('Only people_record (save what you read) and report_result')
    expect((await limited.call('people_record', { people: [{ profileUrl: 'https://www.instagram.com/user1/' }] })).isError).toBeFalsy()
  })

  describe('the end of a list', () => {
    /** Goes down a list of two screens the way the brief says: look, record, scroll. Returns after the look that follows the last scroll. */
    async function toTheBottom(t: ReturnType<typeof setup>, recordFirst = true) {
      t.page.currentUrl = FOLLOWERS
      t.page.items = [person(1), person(2)]
      t.page.box = { top: 0, max: 600 }
      await t.call('browser_snapshot')
      if (recordFirst) await t.call('people_record', { people: [{ profileUrl: person(1).href }, { profileUrl: person(2).href }] })
      t.page.onScroll = () => void (t.page.box = { top: 600, max: 600 })
      await t.call('browser_scroll', { direction: 'down' })
      t.page.items = [person(2), person(3)]
      await t.call('browser_snapshot')
      await t.call('people_record', { people: [{ profileUrl: person(3).href }] })
    }

    it('is not taken on the AI\'s word: the list was at its bottom, but no scroll showed that nothing follows', async () => {
      const t = setup('followers')
      await toTheBottom(t)
      const out = await t.call('people_record', { people: [], end: true })
      expect(out.text).toContain('The end of the list was not taken')
      expect(t.batches.every((batch) => !batch.end)).toBe(true)
    })

    it('is taken when a scroll down did not move the list and the look after it listed nobody new', async () => {
      const t = setup('followers')
      await toTheBottom(t)
      await t.call('browser_scroll', { direction: 'down' })
      await t.call('browser_snapshot')
      const out = await t.call('people_record', { people: [], end: true })
      expect(out.isError).toBeFalsy()
      expect(out.text).toContain('The end of the list is noted.')
      expect(t.batches.at(-1)).toMatchObject({ people: [], end: true })
    })

    it('is not taken when the scroll loaded more of the list, or the look after it listed somebody new', async () => {
      const t = setup('followers')
      await toTheBottom(t)
      // The site loaded another page of the list: the box grew.
      t.page.onScroll = () => void (t.page.box = { top: 700, max: 1400 })
      await t.call('browser_scroll', { direction: 'down' })
      await t.call('browser_snapshot')
      expect((await t.call('people_record', { people: [], end: true })).text).toContain('was not taken')

      const u = setup('followers')
      await toTheBottom(u)
      await u.call('browser_scroll', { direction: 'down' })
      u.page.items = [person(3), person(4)]
      await u.call('browser_snapshot')
      const out = await u.call('people_record', { people: [{ profileUrl: person(4).href }], end: true })
      expect(out.text).toContain('was not taken')
      expect(u.batches.at(-1)).toMatchObject({ people: [{ handle: 'user4' }], end: false })
    })

    it('is not taken when a screen of new people was scrolled past with nobody recorded: what was recorded is not the whole list', async () => {
      const t = setup('followers')
      await toTheBottom(t, false)
      await t.call('browser_scroll', { direction: 'down' })
      await t.call('browser_snapshot')
      const out = await t.call('people_record', { people: [], end: true })
      expect(out.text).toContain('a screen that listed new people was scrolled past')
      expect(t.batches.some((batch) => batch.end)).toBe(false)
    })

    it('is not taken when the page says nothing about where the list is, and belongs to the page it was seen on', async () => {
      const t = setup('followers')
      t.page.currentUrl = FOLLOWERS
      t.page.items = [person(1)]
      await t.call('browser_snapshot')
      await t.call('people_record', { people: [{ profileUrl: person(1).href }] })
      await t.call('browser_scroll', { direction: 'down' })
      await t.call('browser_snapshot')
      expect((await t.call('people_record', { people: [], end: true })).text).toContain('was not taken')

      const u = setup('followers')
      await toTheBottom(u)
      await u.call('browser_scroll', { direction: 'down' })
      await u.call('browser_snapshot')
      // Another page was opened since the end was seen.
      await u.call('watch_open', { place: 1 })
      expect((await u.call('people_record', { people: [], end: true })).text).toContain('was not taken')
    })

    it('reads the end from the page itself when the list is not in a dialog', async () => {
      const t = setup('followers')
      t.page.currentUrl = FOLLOWERS
      t.page.items = [person(1)]
      t.page.scroll = { top: 900, max: 900 }
      await t.call('browser_snapshot')
      await t.call('people_record', { people: [{ profileUrl: person(1).href }] })
      await t.call('browser_scroll', { direction: 'down' })
      await t.call('browser_snapshot')
      expect((await t.call('people_record', { people: [], end: true })).text).toContain('The end of the list is noted.')
    })
  })

  describe('in a reading of likes', () => {
    it('needs the number of a post of the brief', async () => {
      const t = setup('likers', 2)
      t.page.items = [person(1)]
      await t.call('browser_snapshot')
      for (const post of [undefined, 0, 3, 1.5]) expect((await t.call('people_record', { people: [{ profileUrl: person(1).href }], post })).isError).toBe(true)
      expect(t.batches).toEqual([])
    })

    it('hands over the page the AI is on and the page it opened the list from, with the post text the application read there', async () => {
      const t = setup('likers', 2)
      await t.call('watch_open', { place: 2 })
      t.page.post = { href: POST, text: 'The moon in the eighth house, explained.' }
      t.page.items = [{ ref: 'e1', role: 'link', name: '12 likes', href: `${POST}liked_by/` }]
      await t.call('browser_snapshot')
      await t.call('watch_open', { ref: 'e1' })
      t.page.post = null
      t.page.items = [person(1)]
      await t.call('browser_snapshot')
      await t.call('people_record', { people: [{ profileUrl: person(1).href }], post: 1 })
      expect(t.batches).toEqual([
        {
          people: [{ handle: 'user1', profileUrl: 'https://www.instagram.com/user1/' }],
          post: 1,
          end: false,
          pages: [
            { url: 'https://www.instagram.com/p/Abc123/liked_by', body: null },
            { url: 'https://www.instagram.com/p/Abc123', body: 'The moon in the eighth house, explained.' }
          ]
        }
      ])
      // After another place was opened, the page the list came from is forgotten.
      await t.call('watch_open', { place: 1 })
      await t.call('browser_snapshot')
      await t.call('people_record', { people: [{ profileUrl: person(1).href }], post: 2 })
      expect(t.batches[1]?.pages).toEqual([{ url: 'https://www.instagram.com/brand', body: null }])
    })
  })
})

describe('the list of followers that opens only by a press (Instagram)', () => {
  const TOOLS = ['browser_snapshot', 'browser_scroll', 'watch_open', 'watch_back', 'people_record', 'report_result']
  const clicks = (t: { page: PeoplePage }) => t.page.steps.filter((s) => s.step.do === 'click').map((s) => s.step)
  function pressing() {
    const outcomes: FollowersPressOutcome[] = []
    const t = setup('followers', 0, { place: 1, handle: 'brand', done: (outcome) => void outcomes.push(outcome) })
    t.page.control = { ok: true, ref: 'e77', by: 'place' }
    return { ...t, outcomes }
  }

  it('gives the AI no new tool: the tools are the very same six, and none of them clicks', async () => {
    const t = pressing()
    expect(t.toolbox.tools.map((tool) => tool.name)).toEqual(TOOLS)
    expect(t.toolbox.tools).toEqual(setup('followers').toolbox.tools)
    for (const name of ['browser_click', 'browser_type', 'browser_press_key', 'browser_evaluate', 'browser_navigate']) expect((await t.call(name, { ref: 'e77', value: 'x', key: 'Enter', script: '1', url: PROFILE })).isError).toBe(true)
    expect(t.page.steps).toEqual([])
    expect(t.outcomes).toEqual([])
  })

  it('is opened by the application when the AI opens the profile: one press, on the element the application found, and the flow is told', async () => {
    const t = pressing()
    const opened = await t.call('watch_open', { place: 1 })
    expect(opened.isError).toBeFalsy()
    expect(opened.text).toContain('the application opened the list of followers on it')
    expect(t.page.log).toContain(`goto ${PROFILE}`)
    expect(clicks(t)).toEqual([{ do: 'click', ref: 'e77' }])
    expect(t.outcomes).toEqual([{ opened: true, by: 'place' }])
    // The script was asked with the account's own handle, which the address of the page must be.
    expect(t.page.scripts.find((script) => script.includes('followers-control'))).toContain('const handle = "brand";')
    // The open list is read as any list: looked at, scrolled in its dialog, recorded.
    t.page.items = [person(1), person(2)]
    t.page.box = { top: 0, max: 900 }
    expect((await t.call('browser_snapshot')).text).toContain('A dialog is open and its list is at the top.')
    await t.call('browser_scroll', { direction: 'down' })
    expect(t.page.steps.at(-1)?.step).toEqual({ do: 'scroll', direction: 'down', amount: 'screen', dialog: true })
    expect((await t.call('people_record', { people: [{ name: 'user1', profileUrl: person(1).href }] })).isError).toBeFalsy()
    expect(t.batches.map((b) => b.people.map((p) => p.handle))).toEqual([['user1']])
    expect(clicks(t)).toHaveLength(1)
  })

  it('is not opened a second time: the place is refused while the list is open, and nothing more is pressed', async () => {
    const t = pressing()
    await t.call('watch_open', { place: 1 })
    const gotos = t.page.log.filter((line) => line.startsWith('goto')).length
    const again = await t.call('watch_open', { place: 1 })
    expect(again.isError).toBe(true)
    expect(again.text).toContain('it is not opened again')
    expect(t.page.log.filter((line) => line.startsWith('goto'))).toHaveLength(gotos)
    expect(clicks(t)).toHaveLength(1)
    expect(t.outcomes).toHaveLength(1)
  })

  it('says so when the count of followers is not found, presses nothing, and does not try again', async () => {
    const t = pressing()
    t.page.control = { ok: false, reason: 'no_control' }
    const opened = await t.call('watch_open', { place: 1 })
    expect(opened.isError).toBe(true)
    expect(opened.text).toContain('The followers list did not open on Instagram.')
    expect(opened.text).toContain('call report_result with failed')
    expect(t.outcomes).toEqual([{ opened: false, reason: 'no_control' }])
    // The control is there now, and the AI asks again: the application made its one try.
    t.page.control = { ok: true, ref: 'e77', by: 'place' }
    const again = await t.call('watch_open', { place: 1 })
    expect(again.isError).toBe(true)
    expect(again.text).toContain('It was tried once in this reading and is not tried again.')
    expect(clicks(t)).toEqual([])
    expect(t.outcomes).toHaveLength(1)
  })

  it('says so when the press opened nothing: one press, no second one', async () => {
    const t = pressing()
    t.page.pressOpens = false
    const opened = await t.call('watch_open', { place: 1 })
    expect(opened.isError).toBe(true)
    expect(opened.text).toContain('The followers list did not open on Instagram.')
    expect(t.outcomes).toEqual([{ opened: false, reason: 'not_opened' }])
    await t.call('watch_open', { place: 1 })
    expect(clicks(t)).toEqual([{ do: 'click', ref: 'e77' }])
  })

  it('refuses a page that is not the account\'s own profile without a press', async () => {
    const t = pressing()
    t.page.control = { ok: false, reason: 'not_own_profile' }
    expect((await t.call('watch_open', { place: 1 })).isError).toBe(true)
    expect(t.outcomes).toEqual([{ opened: false, reason: 'not_own_profile' }])
    expect(clicks(t)).toEqual([])
  })

  it('presses nothing for any other page: another place, a link of the snapshot, the way back', async () => {
    const t = pressing()
    expect((await t.call('watch_open', { place: 2 })).isError).toBeFalsy()
    t.page.items = [{ ref: 'e1', role: 'link', name: '1,234 followers', href: FOLLOWERS }]
    await t.call('browser_snapshot')
    expect((await t.call('watch_open', { ref: 'e1' })).isError).toBeFalsy()
    await t.call('watch_back')
    expect(t.page.steps).toEqual([])
    expect(t.outcomes).toEqual([])
    expect(t.page.scripts.some((script) => script.includes('followers-control'))).toBe(false)
  })

  it('is never pressed in a reading that was not given the press: followers elsewhere, and every reading of likes', async () => {
    for (const t of [setup('followers'), setup('likers', 1)]) {
      t.page.control = { ok: true, ref: 'e77', by: 'place' }
      expect((await t.call('watch_open', { place: 1 })).isError).toBeFalsy()
      expect(t.page.steps).toEqual([])
      expect(t.page.scripts.some((script) => script.includes('followers-control'))).toBe(false)
    }
  })
})

describe('the other looks are as they were', () => {
  it('a watch mission scrolls the page as ever: the wheel is sent to a dialog\'s box only in a reading of people', async () => {
    const page = new PeoplePage()
    page.currentUrl = PROFILE
    page.items = [person(1)]
    const session = new ControlledSession('acc', async () => page, new TicketAuthority(new FakeClock()))
    const toolbox = new BrowserToolbox({ withPage: (work) => session.withAgentControl('watch', work), hosts: ['instagram.com'], values: {}, sleep: async () => undefined, say: () => undefined, ask: async () => '', note: () => undefined, report: () => undefined, watch: { places: [PROFILE], record: () => ({ stored: 0, known: 0 }), maxFindings: 60, minGapMs: 0 } })
    await toolbox.call('browser_scroll', { direction: 'down' })
    expect(page.steps.map((s) => s.step)).toEqual([{ do: 'scroll', direction: 'down', amount: 'screen' }])
  })

  it('a watch mission asks for the plain look and is told nothing about a dialog\'s box', async () => {
    const page = new PeoplePage()
    page.currentUrl = PROFILE
    page.items = [person(1)]
    page.box = { top: 0, max: 500 }
    const session = new ControlledSession('acc', async () => page, new TicketAuthority(new FakeClock()))
    const toolbox = new BrowserToolbox({ withPage: (work) => session.withAgentControl('watch', work), hosts: ['instagram.com'], values: {}, sleep: async () => undefined, say: () => undefined, ask: async () => '', note: () => undefined, report: () => undefined, watch: { places: [PROFILE], record: () => ({ stored: 0, known: 0 }), maxFindings: 60, minGapMs: 0 } })
    const seen = await toolbox.call('browser_snapshot', {})
    expect(seen.text).not.toContain('A dialog is open')
    expect(page.scripts.at(-1)).toContain('++links > 25')
    expect((await toolbox.call('people_record', { people: [] })).isError).toBe(true)
  })
})
