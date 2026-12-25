// The tools of a post mission (B1): what the AI has and has not, and that the only road to a publication is browser_submit, which types the
// approved content and presses the control while the application holds a ticket for it.

import { describe, expect, it } from 'vitest'
import type { SendTicket } from '../ports'
import { OWNER_HAS_BROWSER } from './toolbox'
import { POST, REPLY, look, setup, submitPost, submitReply } from './post-toolbox-fixture'

describe('the tools of a post mission', () => {
  it('are a small set: looking, getting to the form, waiting, asking the owner, reporting, and browser_submit', () => {
    const t = setup()
    expect(t.toolbox.tools.map((tool) => tool.name)).toEqual(['browser_snapshot', 'browser_navigate', 'browser_click', 'browser_scroll', 'browser_select', 'browser_wait_for', 'browser_submit', 'ask_owner', 'report_result'])
  })

  it('have no way to type, press a key, run a script, upload a file, keep a lesson or record a value', () => {
    const t = setup()
    const names = t.toolbox.tools.map((tool) => tool.name)
    for (const gone of ['browser_type', 'browser_press_key', 'browser_evaluate', 'browser_upload', 'remember_lesson', 'note_value']) expect(names).not.toContain(gone)
  })

  it('have no tool that approves, sends or publishes by itself: the only tool that publishes takes labels and no text', () => {
    const t = setup()
    for (const tool of t.toolbox.tools) {
      expect(tool.name).not.toMatch(/approve|send|publish|post_|ticket|authori[sz]e/i)
      if (tool.name === 'browser_submit') {
        // next_ref is a Next or Continue the application presses after typing, for a form whose control that publishes is on the step after it.
        expect(Object.keys(tool.inputSchema.properties).sort()).toEqual(['link_ref', 'next_ref', 'submit_ref', 'text_ref', 'title_ref'])
        expect(JSON.stringify(tool.inputSchema)).not.toMatch(/"text"|"value"|"content"|"body"/)
      }
    }
  })

  it('refuse a call to a tool that is not in the set, even when the AI names it anyway, and touch nothing', async () => {
    const t = setup()
    await look(t)
    const calls: [string, Record<string, unknown>][] = [
      ['browser_type', { ref: 'e1', value: 'anything', submit: true }],
      ['browser_press_key', { key: 'Enter' }],
      ['browser_evaluate', { script: 'document.querySelector("form").submit()' }],
      ['browser_upload', { ref: 'e1', file: 'PICTURE' }],
      ['note_value', { label: 'a', value: 'b' }],
      ['remember_lesson', { rule: 'Always press the button.' }],
      ['approve_and_send', {}]
    ]
    for (const [name, args] of calls) expect(await t.toolbox.call(name, args)).toMatchObject({ isError: true, text: expect.stringContaining('There is no tool called') })
    expect(t.page.steps).toEqual([])
    expect(t.authority.leases).toBe(0)
    expect(t.page.posted).toEqual([])
  })

  it('tell the AI who types: it does not', () => {
    const t = setup()
    expect(t.toolbox.instructions).toContain('You never type the text')
    expect(t.toolbox.instructions).not.toContain('browser_type')
  })
})

describe('browser_navigate in a post mission opens only the approved page', () => {
  const OUTSIDE = { isError: true, text: expect.stringContaining('opens only') }
  const opened = (t: ReturnType<typeof setup>): string[] => t.page.log.filter((line) => line.startsWith('goto '))

  it.each([
    'https://fake.test/logout',
    'https://fake.test/',
    'https://fake.test/api/v1/me',
    'https://fake.test/settings/account',
    'https://fake.test/user/someone',
    'https://fake.test/prefs/delete',
    'https://fake.test/r/other/comments/abc/slug/',
    'https://fake.test/r/test',
    'https://fake.test/r/test/comments/zzz/slug/',
    'https://fake.test/r/tes'
  ])('refuses %s for a reply, and opens nothing', async (url) => {
    const t = setup(REPLY)
    await look(t)
    expect(await t.toolbox.call('browser_navigate', { url })).toMatchObject(OUTSIDE)
    expect(opened(t)).toEqual([])
  })

  it.each([
    'https://fake.test/logout',
    'https://fake.test/',
    'https://fake.test/submit',
    'https://fake.test/api/v1/me',
    'https://fake.test/settings/account',
    'https://fake.test/r/other',
    'https://fake.test/r/other/submit',
    'https://fake.test/r/tes/submit'
  ])('refuses %s for a new post, and opens nothing', async (url) => {
    const t = setup(POST)
    await look(t)
    expect(await t.toolbox.call('browser_navigate', { url })).toMatchObject(OUTSIDE)
    expect(opened(t)).toEqual([])
  })

  it.each([
    'https://fake.test/r/test/comments/abc/slug/def',
    'https://fake.test/r/test/comments/abc/slug/def/',
    'https://fake.test/r/test/comments/abc/slug/',
    'https://fake.test/r/test/comments/abc/slug/#',
    'https://FAKE.test/r/Test/comments/abc/slug/def?context=3',
    'https://www.fake.test/r/test/comments/abc/slug/'
  ])('opens %s for a reply: the approved page, a reload of it, and its own thread', async (url) => {
    const t = setup(REPLY)
    expect((await t.toolbox.call('browser_navigate', { url })).isError).toBeUndefined()
    expect(opened(t)).toEqual([`goto ${url}`])
  })

  it.each([
    'https://fake.test/r/test',
    'https://fake.test/r/test/',
    'https://fake.test/r/test/submit',
    'https://fake.test/r/test/submit?selftext=true',
    'https://fake.test/r/test/submit/?type=IMAGE'
  ])('opens %s for a new post: the community, and the submit page the brief sends it to', async (url) => {
    const t = setup(POST)
    expect((await t.toolbox.call('browser_navigate', { url })).isError).toBeUndefined()
    expect(opened(t)).toEqual([`goto ${url}`])
  })

  it('still refuses a page that is not on the platform in its own words, and one that is not http', async () => {
    const t = setup(POST)
    expect(await t.toolbox.call('browser_navigate', { url: 'https://evil.example/r/test' })).toMatchObject({ isError: true, text: expect.stringContaining('Only addresses on fake.test') })
    expect(await t.toolbox.call('browser_navigate', { url: 'file:///etc/passwd' })).toMatchObject({ isError: true })
    expect(opened(t)).toEqual([])
  })

  it('tells the AI what to do when a sign-in or a human check is in the way: report it, do not go around', async () => {
    const t = setup(POST)
    const refused = await t.toolbox.call('browser_navigate', { url: 'https://fake.test/login' })
    expect(refused.text).toContain('needs_owner')
  })

  it('leaves the other missions alone: a sign-up may open any page of the platform', async () => {
    const t = setup(REPLY, { post: undefined })
    expect((await t.toolbox.call('browser_navigate', { url: 'https://fake.test/logout' })).isError).toBeUndefined()
    expect(opened(t)).toEqual(['goto https://fake.test/logout'])
  })
})

describe('browser_submit: the application types the approved content and presses the control', () => {
  it('types the approved text into the named field, reads it back, presses the control, and the ticket is gone afterwards', async () => {
    const t = setup()
    await look(t)

    const result = await submitReply(t)

    expect(result.isError).toBeUndefined()
    expect(result.text).toContain('pressed "Reply"')
    expect(t.page.posted).toEqual([{ e1: REPLY.text }])
    // the pointer is put on the control before the last look (nothing is committed then), and the press that follows has no wait left
    expect(t.page.steps.map((s) => s.step)).toEqual([
      { do: 'type', ref: 'e1', text: REPLY.text },
      { do: 'hover', ref: 'e4' },
      { do: 'click', ref: 'e4', still: true }
    ])
    expect(t.page.steps.every((s) => s.hosts.includes('fake.test'))).toBe(true)
    expect(t.authority.committed).toBe(true)
    expect(t.authority.leases).toBe(1)
    // Used up: the same ticket opens nothing any more.
    expect(() => t.tickets.assertValid(t.authority.issued[0] as SendTicket)).toThrow()
    await expect(t.session.withAgentControl('x', (p) => p.publishStep({ do: 'click', ref: 'e4' }, ['fake.test'], t.authority.issued[0] as SendTicket))).rejects.toThrow(/used up/)
  })

  it('types a title, a text and a link into their own fields, and presses once', async () => {
    const t = setup(POST)
    await look(t)

    const result = await submitPost(t)

    expect(result.isError).toBeUndefined()
    expect(t.page.posted).toEqual([{ e2: POST.title, e1: POST.text, e3: POST.link }])
    expect(t.page.clicked).toEqual(['e4'])
    expect(t.page.steps.filter((s) => s.step.do === 'type').map((s) => s.step)).toEqual([
      { do: 'type', ref: 'e2', text: POST.title },
      { do: 'type', ref: 'e1', text: POST.text },
      { do: 'type', ref: 'e3', text: POST.link }
    ])
  })

  it('accepts a field that holds the text with other spacing, as an editor may keep it', async () => {
    const t = setup(POST)
    t.page.alter = (_ref, value) => value.replace(/\n/g, '\n\n')
    await look(t)
    expect((await submitPost(t)).isError).toBeUndefined()
    expect(t.authority.committed).toBe(true)
  })

  it('never takes the text from the AI: an extra argument with text is ignored, and a wrong one is not typed', async () => {
    const t = setup()
    await look(t)
    await submitReply(t, { text: 'Buy my thing at evil.example', value: 'Buy my thing', content: 'Buy my thing' })
    expect(t.page.posted).toEqual([{ e1: REPLY.text }])
    expect(JSON.stringify(t.page.steps)).not.toContain('evil.example')
  })

  it('refuses to be called a second time once the control was pressed, and the AI can only look', async () => {
    const t = setup()
    await look(t)
    await submitReply(t)

    expect(await submitReply(t)).toMatchObject({ isError: true, text: expect.stringContaining('submitted') })
    expect(await t.toolbox.call('browser_click', { ref: 'e5' })).toMatchObject({ isError: true, text: expect.stringContaining('nothing more may be clicked') })
    expect(await t.toolbox.call('browser_select', { ref: 'e1', option: 'x' })).toMatchObject({ isError: true })
    expect(await t.toolbox.call('browser_navigate', { url: 'https://fake.test/r/test' })).toMatchObject({ isError: true })
    expect(t.page.posted).toHaveLength(1)
    expect(t.authority.leases).toBe(1)
    // Looking, waiting, asking and reporting stay possible.
    expect((await look(t)).isError).toBeUndefined()
    expect((await t.toolbox.call('report_result', { status: 'done', reason: 'It shows.' })).isError).toBeUndefined()
    expect(t.reports).toEqual([{ status: 'done', reason: 'It shows.' }])
  })
})

describe('limits of the mission', () => {
  it('has the number of calls it was given, and says so', async () => {
    const t = setup(REPLY, { maxCalls: 3 })
    await look(t)
    await look(t)
    await look(t)
    expect(await look(t)).toMatchObject({ isError: true, text: expect.stringContaining('used all 3 tool calls') })
  })

  it('stops at the owner\'s stop', async () => {
    const abort = new AbortController()
    const t = setup(REPLY, { signal: abort.signal })
    await look(t)
    abort.abort()
    expect(await submitReply(t)).toMatchObject({ isError: true, text: expect.stringContaining('The owner stopped this task') })
    expect(t.authority.leases).toBe(0)
  })

  it('tells the AI the owner has the browser, between two calls, and waits for them', async () => {
    const t = setup()
    await look(t)
    t.session.takeControl()
    expect(await look(t)).toMatchObject({ isError: true, text: OWNER_HAS_BROWSER })
    expect(await submitReply(t)).toMatchObject({ isError: true, text: OWNER_HAS_BROWSER })
    expect(t.authority.leases).toBe(0)
    expect(t.page.steps).toEqual([])
  })
})

describe('the steps of a publishing mission are kept for the log (DEC-051)', () => {
  it('has nothing before the AI does anything, and nothing in the other missions', async () => {
    const t = setup()
    expect(t.toolbox.steps).toBeNull()
    const other = setup(POST, { post: undefined })
    other.page.items.push({ ref: 'e9', role: 'button', name: 'Add flair' })
    await look(other)
    await other.toolbox.call('browser_click', { ref: 'e9' })
    expect(other.toolbox.steps).toBeNull()
  })

  it('records the address it opened (without a query), the looks, the label it clicked and why the application refused', async () => {
    const t = setup()
    await t.toolbox.call('browser_navigate', { url: 'https://fake.test/r/test/comments/abc/slug/?utm_source=share&token=secret#top' })
    await look(t)
    expect((await t.toolbox.call('browser_click', { ref: 'e4' })).isError).toBeUndefined()
    t.page.fields.set('e1', 'Typed by the owner in the window')
    await t.toolbox.call('browser_click', { ref: 'e4' })
    const steps = t.toolbox.steps ?? ''
    expect(steps).toContain("The AI's steps: 1. opened fake.test/r/test/comments/abc/slug/ | 2. looked at the page | 3. clicked \"Reply\" | ")
    expect(steps).toContain('4. clicked "Reply" (refused: A field on this page holds text')
    expect(steps).not.toMatch(/utm_source|token|secret|#top/)
    expect(steps).not.toContain('Typed by the owner')
    expect(steps.length).toBeLessThanOrEqual(2000)
  })

  it('never names a field that takes text: what it holds can be its name, and it can be the approved text', async () => {
    const t = setup()
    t.page.nameFieldsByContent = true // an editor built on a div is named by what it holds
    t.page.fields.set('e1', 'The approved words that were typed into the form')
    await look(t)
    expect((await t.toolbox.call('browser_click', { ref: 'e1' })).isError).toBe(true) // the form holds text
    expect((await t.toolbox.call('browser_select', { ref: 'e1', option: 'x' })).isError).toBe(true)
    const steps = t.toolbox.steps ?? ''
    expect(steps).toContain('2. clicked a text box (refused:')
    expect(steps).toContain('chose "x" in a text box (refused:')
    expect(steps).not.toContain('approved words')
  })

  it('cuts the words of a page out of a refusal: the human check and the warning of the site', async () => {
    const check = setup()
    check.page.humanCheck = 'Solve the puzzle for Jane Doe'
    await look(check)
    expect((await check.toolbox.call('browser_click', { ref: 'e5' })).isError).toBe(true)
    expect(check.toolbox.steps).toContain('clicked "Cancel" (refused: A human check is on the page)')
    expect(check.toolbox.steps).not.toContain('Jane Doe')

    const warned = setup()
    warned.page.alerts = ['You are doing that too much. Try again in 9 minutes.']
    await look(warned)
    expect((await warned.toolbox.call('browser_click', { ref: 'e5' })).isError).toBe(true)
    expect(warned.toolbox.steps).toContain('(refused: The site shows a warning)')
    expect(warned.toolbox.steps).not.toMatch(/too much|9 minutes/)
  })

  it('records a refused browser_submit with the button it named and never the text it was to type', async () => {
    const t = setup()
    t.page.alter = (_ref, value) => value.replace('Natal Mystic', '***')
    await look(t)
    expect(await submitReply(t)).toMatchObject({ isError: true, text: expect.stringContaining('does not hold exactly the approved text') })
    const steps = t.toolbox.steps ?? ''
    expect(steps).toContain('2. called browser_submit with "Reply" (refused: Nothing was submitted:')
    expect(steps).not.toMatch(/Glad it helps|Natal Mystic|\*\*\*|biased/)
  })

  it('records a step that threw, and says nothing of what the error was', async () => {
    const t = setup()
    await look(t)
    t.page.crashOnClick = true
    await expect(submitReply(t)).rejects.toThrow('the page crashed')
    expect(t.toolbox.steps).toContain('2. called browser_submit with "Reply" (refused: The application could not carry the step out.)')
    expect(t.toolbox.steps).not.toContain('the page crashed')
  })

  it('writes the same refused step several times in a row once, and does not record a call made after the mission was stopped', async () => {
    const stop = new AbortController()
    const t = setup(REPLY, { signal: stop.signal })
    await look(t)
    t.page.fields.set('e1', 'Typed by the owner')
    for (let i = 0; i < 3; i++) await t.toolbox.call('browser_click', { ref: 'e4' })
    stop.abort()
    for (let i = 0; i < 5; i++) expect(await t.toolbox.call('browser_click', { ref: 'e4' })).toMatchObject({ isError: true, text: expect.stringContaining('stopped') })
    const steps = t.toolbox.steps ?? ''
    expect(steps).toContain('2. clicked "Reply" (refused: A field on this page holds text')
    expect(steps).toContain('(×3)')
    expect(steps.split(' | ')).toHaveLength(2)
  })

  it('keeps no more than 25 steps of a long mission and says how many it left out', async () => {
    const t = setup()
    for (let i = 0; i < 30; i++) await t.toolbox.call('browser_navigate', { url: `https://fake.test/r/test/comments/abc/slug/${i}` })
    const steps = t.toolbox.steps ?? ''
    expect(steps.startsWith("The AI's steps (the first 5 are left out): 6. opened fake.test/r/test/comments/abc/slug/5 | ")).toBe(true)
    expect(steps).toContain('30. opened fake.test/r/test/comments/abc/slug/29')
    expect(steps.split(' | ')).toHaveLength(25)
  })

  it('refuses auxiliary fields like Add location, Add collaborators, or Write alt text as text_ref', async () => {
    for (const badName of ['Add location', 'Add collaborators', 'Write alt text...', 'Search']) {
      const t = setup(
        { kind: 'post', title: null, text: 'Every year I forget how early it gets dark.', link: null, destination: 'https://www.instagram.com/boris_chart_notebook/' },
        { hosts: ['instagram.com'] }
      )
      t.page.currentUrl = 'https://www.instagram.com/boris_chart_notebook/'
      t.page.items = [
        { ref: 'e1', role: 'input:text', name: badName },
        { ref: 'e2', role: 'textbox', name: 'Write a caption...' },
        { ref: 'e3', role: 'button', name: 'Share' }
      ]
      await look(t)
      const res = await t.toolbox.call('browser_submit', { text_ref: 'e1', submit_ref: 'e3' })
      expect(res.isError).toBe(true)
      expect(res.text).toContain('not the caption/post text field')
      expect(t.authority.leases).toBe(0)
      expect(t.page.posted).toEqual([])
    }
  })

  it('refuses to press Share when Instagram still shows a 0/2,200 caption counter right before submit', async () => {
    const t = setup(
      { kind: 'post', title: null, text: 'Every year I forget how early it gets dark.', link: null, destination: 'https://www.instagram.com/boris_chart_notebook/' },
      { hosts: ['instagram.com'] }
    )
    t.page.currentUrl = 'https://www.instagram.com/boris_chart_notebook/'
    t.page.items = [
      { ref: 'e2', role: 'textbox', name: 'Add a caption...' },
      { ref: 'e3', role: 'button', name: 'Share' }
    ]
    const origRead = t.page.read.bind(t.page)
    t.page.read = async <T>(script: string): Promise<T> => {
      if (script.includes('/* ppd-caption-counter ')) {
        return { counterZero: true, counter: '0/2,200', diag: 'div role=textbox ce=true lex=true lexText=false' } as T
      }
      return origRead<T>(script)
    }
    await look(t)
    const res = await t.toolbox.call('browser_submit', { text_ref: 'e2', submit_ref: 'e3' })
    expect(res.isError).toBe(true)
    expect(res.text).toContain('0/2,200')
    expect(res.text).toContain('div role=textbox')
    expect(t.toolbox.submitDiag).toContain('counter=0/2,200')
    expect(t.authority.committed).toBe(false)
    expect(t.page.posted).toEqual([])
  })

  it('refuses to press Share when Instagram still displays its empty "Add a caption..." placeholder', async () => {
    const t = setup(
      { kind: 'post', title: null, text: 'Every year I forget how early it gets dark.', link: null, destination: 'https://www.instagram.com/boris_chart_notebook/' },
      { hosts: ['instagram.com'] }
    )
    t.page.currentUrl = 'https://www.instagram.com/boris_chart_notebook/'
    t.page.items = [
      { ref: 'e2', role: 'textbox', name: 'Add a caption...' },
      { ref: 'e3', role: 'button', name: 'Share' }
    ]
    const origRead = t.page.read.bind(t.page)
    t.page.read = async <T>(script: string): Promise<T> => {
      if (script.includes('/* ppd-caption-counter ')) {
        return { counterZero: false, counter: null, placeholderVisible: true, diag: 'div role=textbox ce=true lex=true lexText=false hasFocus=true active=true' } as T
      }
      return origRead<T>(script)
    }
    await look(t)
    const res = await t.toolbox.call('browser_submit', { text_ref: 'e2', submit_ref: 'e3' })
    expect(res.isError).toBe(true)
    expect(res.text).toContain('Add a caption...')
    expect(t.toolbox.submitDiag).toContain('placeholder=true')
    expect(t.authority.committed).toBe(false)
    expect(t.page.posted).toEqual([])
  })
})
