// Site profiles (DEC-009): the draft must be about this site, so its parts are looked for on the pages that were read.

import { describe, expect, it } from 'vitest'
import type { FakePage } from '../testing/fakes'
import { draftArgs, GOOD, HOME, opened, setup, writes, type Setup, type SiteSpec } from './profiles-fixture'

describe('channels.draftProfile: a draft must name parts that exist on the pages that were read', () => {
  const THREAD = 'https://forum.example.com/t/1'
  const GROUNDED = { ...GOOD, discussions: '[data-discussion]', comments: '[data-comment]' }
  const reads = (page: FakePage): number => page.log.filter((entry) => entry === 'count').length

  /** The forum's front page (with a topic link) and one thread, so a discussion page is read as well. */
  const withThread = (): Record<string, SiteSpec> => ({
    [HOME]: { title: 'Example forum', outline: 'body\n  ul.topics', links: [{ href: THREAD, text: 'Topic one' }] },
    [THREAD]: { title: 'Topic one', outline: 'body\n  div.posts' }
  })

  async function drafted(s: Setup, definition: unknown = GROUNDED) {
    s.w.t.engine.on('channels.site_profile', JSON.stringify(definition))
    return s.profiles.draftProfile(draftArgs(s))
  }

  it('a page with no discussions at all: selectors that match nothing make the draft invalid, with the reason first', async () => {
    const s = await setup({ site: { 'https://example.com/': { title: 'Example Domain', outline: 'body\n  div\n    h1 "Example Domain"\n    p "This domain is for use in documentation."' } } })
    const definition = { ...GROUNDED, host: 'example.com', discussions: '[data-discussion]', comments: '[data-comment]', login: '[data-logged-in=true]' }
    s.w.t.engine.on('channels.site_profile', JSON.stringify(definition))
    const draft = await s.w.call('channels.draftProfile', draftArgs(s, 'https://example.com/'))

    const reason = 'The draft names parts of the page that do not exist on the pages that were read: [data-discussion]'
    expect(draft).toMatchObject({ host: 'example.com', definition, valid: false, problems: [reason], summary: [] })
    expect(draft.instructions[0]).toBe(reason)
    expect(draft.instructions.length).toBeGreaterThan(3)
    expect(s.connector.saved).toEqual([]) // nothing is saved
    expect(writes(s.page)).toEqual([])
    expect(s.w.core.log.list(10, 'warn').some((e) => e.message.includes(reason))).toBe(true)
  })

  it('selectors that match give a summary line the owner can check, and the draft stays valid', async () => {
    const s = await setup()
    s.page.matches[HOME] = { '[data-discussion]': 12 }
    const draft = await drafted(s)
    expect(draft).toMatchObject({ valid: true, problems: [], instructions: [] })
    expect(draft.summary).toEqual(['Site: Example forum (forum.example.com)', 'Reads discussions', 'Found 12 discussions on the page that was read.'])
    expect(writes(s.page)).toEqual([])
    expect(s.page.log.every((entry) => /^(goto|read|wait|url|count)\b/.test(entry))).toBe(true)
  })

  it('says "1 discussion" for one match', async () => {
    const s = await setup()
    s.page.matches[HOME] = { '[data-discussion]': 1 }
    expect((await drafted(s)).summary).toContain('Found 1 discussion on the page that was read.')
  })

  it('a selector that matches on any one of the pages that were read is enough', async () => {
    const s = await setup()
    s.page.matches['https://forum.example.com/c/general'] = { '[data-discussion]': 3 }
    const draft = await drafted(s)
    expect(draft.valid).toBe(true)
    expect(draft.summary).toContain('Found 3 discussions on the page that was read.')
  })

  it('looks at the pages that were read again, and only those', async () => {
    const s = await setup()
    s.page.matches[HOME] = { '[data-discussion]': 2 }
    await drafted(s)
    const visits = opened(s.page)
    expect(visits.slice(0, 3)).toEqual([HOME, 'https://forum.example.com/new-topic', 'https://forum.example.com/c/general'])
    expect(visits.slice(3)).toEqual([HOME, 'https://forum.example.com/new-topic', 'https://forum.example.com/c/general'])
    expect(reads(s.page)).toBe(3)
  })

  it('counts comments on a discussion page that was read', async () => {
    const s = await setup({ site: withThread() })
    s.page.matches[HOME] = { '[data-discussion]': 4 }
    s.page.matches[THREAD] = { '[data-comment]': 7 }
    const draft = await drafted(s)
    expect(draft.valid).toBe(true)
    expect(draft.summary).toEqual(expect.arrayContaining(['Found 4 discussions on the page that was read.', 'Found 7 comments on the discussion page that was read.']))
  })

  it('a discussion page without comments is said, not held against the draft (a thread without replies is normal)', async () => {
    const s = await setup({ site: withThread() })
    s.page.matches[HOME] = { '[data-discussion]': 4 }
    const draft = await drafted(s)
    expect(draft.valid).toBe(true)
    expect(draft.summary.at(-1)).toMatch(/^No comments were visible on the discussion page that was read/)
  })

  it('does not look for comments when no discussion page was read', async () => {
    const s = await setup()
    s.page.matches[HOME] = { '[data-discussion]': 4 }
    const draft = await drafted(s)
    expect(draft.summary.join(' ')).not.toMatch(/comment/i)
  })

  it('a profile that names no selectors is left as it is, and the pages are not opened again', async () => {
    const s = await setup()
    const draft = await drafted(s, GOOD)
    expect(draft.valid).toBe(true)
    expect(opened(s.page)).toHaveLength(3)
    expect(reads(s.page)).toBe(0)
  })

  it('a selector the page rejects matches nothing', async () => {
    const s = await setup()
    s.page.countAnswer = -1
    const draft = await drafted(s)
    expect(draft.valid).toBe(false)
    expect(draft.problems).toEqual(['The draft names parts of the page that do not exist on the pages that were read: [data-discussion]'])
  })

  it('does not call a draft wrong when it could not be checked: an unusable answer, a page that will not load, a site that moved', async () => {
    const unusable = await setup()
    unusable.page.countAnswer = 'about:blank'
    expect((await drafted(unusable)).problems).toEqual(['The draft could not be checked against the site. Try again.'])

    const broken = await setup()
    let gotos = 0
    broken.page.onGoto = () => {
      gotos += 1
      if (gotos > 3) throw new Error('net::ERR_FAILED')
    }
    const draft = await drafted(broken)
    expect(draft.valid).toBe(false)
    expect(draft.problems).toEqual(['The draft could not be checked against the site. Try again.'])
    expect(draft.instructions[0]).toBe(draft.problems[0])

    const moved = await setup()
    moved.page.onGoto = () => {
      if (opened(moved.page).length > 3) moved.page.redirects[HOME] = 'https://elsewhere.example.org/'
    }
    moved.page.matches[HOME] = { '[data-discussion]': 5 }
    moved.page.matches['https://elsewhere.example.org/'] = { '[data-discussion]': 5 }
    const redirected = await drafted(moved)
    expect(redirected.valid).toBe(false) // a count on another site proves nothing about this one
  })

  it('when the person takes the browser while the draft is checked, the draft is held back, not accepted', async () => {
    const s = await setup()
    s.page.matches[HOME] = { '[data-discussion]': 5 }
    s.page.onGoto = () => {
      if (opened(s.page).length === 4) s.w.t.browser.sessions.get(s.accountId)?.takeControl()
    }
    const draft = await drafted(s)
    expect(draft.valid).toBe(false)
    expect(draft.problems[0]).toMatch(/could not be checked against the site/)
    expect(s.connector.saved).toEqual([])
  })

  it('checking has its own budget: when it is used up before anything was counted, the draft is reported as not checked', async () => {
    const s = await setup({ groundingBudgetMs: 500 })
    s.page.matches[HOME] = { '[data-discussion]': 5 }
    const draft = await drafted(s)
    expect(draft.valid).toBe(false)
    expect(draft.problems).toEqual(['The draft could not be checked against the site. Try again.'])
    expect(reads(s.page)).toBe(0)
  })

  it('a match found before the checking budget ran out is enough', async () => {
    let clock = 0
    const s = await setup({ now: () => clock })
    s.page.matches[HOME] = { '[data-discussion]': 5 }
    s.page.onGoto = () => (clock += 20_000) // reading takes 60 s in all; checking has 30 s, so only two pages are reached
    const draft = await drafted(s)
    expect(draft.valid).toBe(true)
    expect(draft.summary).toContain('Found 5 discussions on the page that was read.')
  })

  it('what the AI says about its own check is not trusted: a draft it calls valid is still checked', async () => {
    const s = await setup({
      ai: { draftSiteProfile: async () => ({ host: 'forum.example.com', definition: GROUNDED, valid: true, problems: [], summary: ['The AI says it found 40 discussions'], instructions: [] }) }
    })
    const draft = await s.profiles.draftProfile(draftArgs(s))
    expect(draft.valid).toBe(false)
    expect(draft.summary).toEqual([])
  })
})
