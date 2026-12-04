// The tools of a post mission (B1): what the AI has and has not, and that the only road to a publication is browser_submit, which types the
// approved content and presses the control while the application holds a ticket for it.

import { describe, expect, it } from 'vitest'
import { ControlledSession } from '../browser-session'
import type { PageStep, PageStepResult, SendTicket } from '../ports'
import { FakeClock, FakePage } from '../testing/fakes'
import { TicketAuthority } from '../tickets'
import { TestAuthority } from './post-test-helpers'
import type { ApprovedContent } from './post-submit'
import { BrowserToolbox, OWNER_HAS_BROWSER, SESSION_MOVED, type ToolboxDeps } from './toolbox'

interface Item {
  ref: string
  role: string
  name: string
  disabled?: boolean
  submits?: boolean
  form?: number
  parent?: string
  value?: string
}

/** A compose form that behaves like a site: typed text lands in fields, a press of the submit control posts what the fields hold. */
class FormPage extends FakePage {
  items: Item[] = [
    { ref: 'e1', role: 'textarea', name: 'Add a comment' },
    { ref: 'e2', role: 'input:text', name: 'Title' },
    { ref: 'e3', role: 'input:url', name: 'Link' },
    { ref: 'e4', role: 'button', name: 'Reply' },
    { ref: 'e5', role: 'link', name: 'Cancel' },
    { ref: 'e6', role: 'button', name: 'Post (disabled)', disabled: true },
    // A control whose name does not say that it publishes, and whose press submits the form all the same: what the held-text guard is for.
    { ref: 'e8', role: 'button', name: 'Continue' }
  ]
  fields = new Map<string, string>()
  alerts: string[] = []
  humanCheck = ''
  /** How far the page is scrolled, when a test wants the look to say it. */
  scroll: { top: number; max: number } | null = null
  /** What a press posted: the content of every field at that moment. */
  readonly posted: Record<string, string>[] = []
  readonly clicked: string[] = []
  /** Forced answers for page steps, by the step's position among all steps (0-based). */
  forced = new Map<number, PageStepResult>()
  /** A page that crashes when a control is pressed. */
  crashOnClick = false
  /** A site that alters what is typed. */
  alter: ((ref: string, value: string) => string) | null = null
  /** Runs before a step is carried out (a test takes the browser here). */
  beforeStep: ((step: PageStep) => void) | null = null
  /** Runs before a script is read (a test stops the mission, or changes the page, at a moment of its choice). */
  beforeRead: ((script: string) => void) | null = null
  /** An address that carries its content: `?title=` and `?text=` fill the title and the text of the form when the page loads. */
  prefillFromAddress = false
  /** Text the site puts back into fields every time a page loads (a restored draft), by label. */
  restore: Record<string, string> = {}
  /** Text in places the snapshot does not list (a hidden field, a field beyond the first 160 elements). */
  hidden: string[] = []
  /** An editor built on a div has no name of its own: once it holds text it is named by that text. */
  nameFieldsByContent = false
  /** A page whose fields cannot be read. */
  fieldsUnreadable = false
  /** A page on which the script that reads the fields fails (it throws). */
  readThrows = false
  private stepNumber = 0

  /** Loads a page like a browser does: a new document starts empty, except what the address or the site fills in; a change of the fragment only keeps the document and what its fields hold. */
  override async goto(url: string): Promise<void> {
    const previous = this.currentUrl
    await super.goto(url)
    this.currentUrl = url
    if (url.includes('#') && url.split('#')[0] === previous.split('#')[0]) return
    this.fields.clear()
    this.hidden = []
    if (this.prefillFromAddress) {
      const query = new URL(url).searchParams
      const title = query.get('title')
      const text = query.get('text')
      if (title) this.fields.set('e2', title)
      if (text) this.fields.set('e1', text)
    }
    for (const [ref, text] of Object.entries(this.restore)) this.fields.set(ref, text)
  }
  override async read<T>(script: string): Promise<T> {
    this.log.push(`read ${script.slice(0, 40)}`)
    this.beforeRead?.(script)
    if (script.includes('ppd-form-text')) {
      if (this.readThrows) throw new Error('the script failed')
      if (this.fieldsUnreadable) return 'not an answer' as T
      const blank = (text: string): boolean => text.replace(/[\s\u200b-\u200d\u2060\ufeff]/g, '') === ''
      const typed = [...this.fields].filter(([, text]) => !blank(text)).map(([ref, text]) => ({ ref, text }))
      return [...typed, ...this.hidden.map((text) => ({ ref: null, text }))] as T
    }
    if (script.includes('agent-snapshot')) {
      return {
        url: this.currentUrl,
        title: 'Thread',
        text: 'A thread',
        alerts: this.alerts,
        humanCheck: this.humanCheck,
        ...(this.scroll ? { scroll: this.scroll } : {}),
        elements: this.items.map((i) => ({
          ...i,
          ...(this.fields.has(i.ref) ? { value: this.fields.get(i.ref)?.slice(0, 60) } : {}),
          ...(this.nameFieldsByContent && i.ref === 'e1' && this.fields.has('e1') ? { name: this.fields.get('e1')?.slice(0, 60) } : {})
        }))
      } as T
    }
    const field = /ppd-field (e\d+)/.exec(script)
    if (field) return (this.fields.has(field[1] as string) ? this.fields.get(field[1] as string) : null) as T
    return undefined as T
  }
  override async pageStep(step: PageStep, hosts: string[]): Promise<PageStepResult> {
    this.log.push(`pageStep ${step.do}`)
    this.steps.push({ step, hosts })
    this.beforeStep?.(step)
    const forced = this.forced.get(this.stepNumber++)
    if (forced) return forced
    if (step.do === 'key') return { status: 'done', detail: 'key' }
    if (!('ref' in step)) return { status: 'done', detail: 'ok' }
    const item = this.items.find((i) => i.ref === step.ref)
    if (!item) return { status: 'not_found', detail: 'no such element' }
    if (step.do === 'type') {
      this.fields.set(step.ref, this.alter ? this.alter(step.ref, step.text) : step.text)
      return { status: 'done', detail: 'typed' }
    }
    if (step.do === 'click') {
      if (this.crashOnClick) throw new Error('the page crashed')
      if (item.disabled) return { status: 'refused', detail: 'disabled' }
      this.clicked.push(step.ref)
      if (['e4', 'e8', 'e21'].includes(step.ref)) {
        this.posted.push(Object.fromEntries(this.fields))
        // A site empties its form once the comment is posted.
        this.fields.clear()
      }
      return { status: 'done', detail: 'clicked' }
    }
    return { status: 'done', detail: 'ok' }
  }
}

const REPLY: ApprovedContent = { kind: 'reply', title: null, text: 'Glad it helps. I work on Natal Mystic, so I am biased.', link: null, destination: 'https://fake.test/r/test/comments/abc/slug/def' }
const POST: ApprovedContent = { kind: 'post', title: 'Why I built a chart app', text: 'It started with a spreadsheet.\nDisclosure: I am the developer.', link: 'https://natal.example/', destination: 'https://fake.test/r/test' }

function setup(content: ApprovedContent = REPLY, over: Partial<ToolboxDeps> = {}) {
  const clock = new FakeClock()
  const tickets = new TicketAuthority(clock)
  const page = new FormPage()
  if (content.kind === 'post') page.currentUrl = 'https://fake.test/r/test/submit'
  else page.currentUrl = 'https://fake.test/r/test/comments/abc/slug/'
  const session = new ControlledSession('acc', async () => page, tickets)
  const authority = new TestAuthority(tickets, content)
  const time = { now: 10_000 }
  const sleeps: number[] = []
  const said: string[] = []
  const reports: { status: string; reason: string }[] = []
  const toolbox = new BrowserToolbox({
    withPage: (work) => session.withAgentControl('post', work),
    hosts: ['fake.test'],
    values: {},
    sleep: async (ms) => {
      sleeps.push(ms)
      page.log.push('sleep')
      time.now += ms
    },
    say: (line) => said.push(line),
    ask: async () => 'done',
    note: () => undefined,
    report: (result) => reports.push(result),
    askWaitMs: 20,
    post: { authority, minGapMs: 2000, now: () => time.now },
    ...over
  })
  return { clock, tickets, page, session, authority, toolbox, time, sleeps, said, reports }
}

type Setup = ReturnType<typeof setup>
const look = (t: Setup) => t.toolbox.call('browser_snapshot', {})
const submitReply = (t: Setup, extra: Record<string, unknown> = {}) => t.toolbox.call('browser_submit', { text_ref: 'e1', submit_ref: 'e4', ...extra })
const submitPost = (t: Setup, extra: Record<string, unknown> = {}) => t.toolbox.call('browser_submit', { title_ref: 'e2', text_ref: 'e1', link_ref: 'e3', submit_ref: 'e4', ...extra })

describe('browser_submit never writes a post into the account\'s own profile (DEC-035)', () => {
  const profileProblem = /own profile/

  it.each(['Bio', 'Edit bio', 'Username', 'User name', 'Phone number', 'Add phone number', 'Display name', 'Biografía', 'Nombre de usuario', 'Біографія', 'Пароль', 'profile_pic'])('refuses a field named "%s": nothing is typed or pressed', async (name) => {
    const t = setup()
    t.page.items.find((i) => i.ref === 'e1')!.name = name
    await look(t)
    const result = await submitReply(t)
    expect(result).toMatchObject({ isError: true, text: expect.stringMatching(profileProblem) })
    expect(t.page.steps).toEqual([])
    expect(t.authority.committed).toBe(false)
    expect(t.page.posted).toEqual([])
  })

  it('refuses a control that is about the profile, even one named like Save', async () => {
    const t = setup()
    t.page.items.find((i) => i.ref === 'e4')!.name = 'Save profile settings'
    await look(t)
    expect(await submitReply(t)).toMatchObject({ isError: true, text: expect.stringMatching(profileProblem) })
    expect(t.page.steps).toEqual([])
  })

  it('refuses a form that holds a profile field next to the one the text goes into, whatever the text field is called', async () => {
    const t = setup()
    for (const ref of ['e1', 'e4']) t.page.items.find((i) => i.ref === ref)!.form = 1
    t.page.items.push({ ref: 'e9', role: 'input:tel', name: 'Phone number', form: 1 })
    await look(t)
    const result = await submitReply(t)
    expect(result).toMatchObject({ isError: true, text: expect.stringMatching(profileProblem) })
    expect(result.text).toContain('Phone number')
    expect(t.page.steps).toEqual([])
  })

  it('does not mind a profile field in ANOTHER form of the page: a post form is judged by its own', async () => {
    const t = setup()
    for (const ref of ['e1', 'e4']) t.page.items.find((i) => i.ref === ref)!.form = 1
    t.page.items.push({ ref: 'e9', role: 'input:tel', name: 'Phone number', form: 2 })
    await look(t)
    expect((await submitReply(t)).isError).toBeUndefined()
  })

  it('does not refuse an approved text that talks about the profile: only the names of the page are judged, and only before the typing', async () => {
    const t = setup({ ...REPLY, text: 'Edit profile, change your bio, set a password: here is how.' })
    t.page.nameFieldsByContent = true // after the typing the field is named by the text, which the profile words must not judge
    await look(t)
    expect((await submitReply(t)).isError).toBeUndefined()
    expect(t.page.posted).toHaveLength(1)
  })
})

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

describe('a click of the AI\'s own publishes nothing: the form is empty until the application types', () => {
  it('leaves every field empty and posts nothing when the AI presses the control itself', async () => {
    const t = setup()
    await look(t)
    const result = await t.toolbox.call('browser_click', { ref: 'e8' })
    expect(result.isError).toBeUndefined()
    // The page received a press, but no field holds anything: there was nothing to publish.
    expect(t.page.posted).toEqual([{}])
    expect(t.page.fields.size).toBe(0)
    expect(t.authority.leases).toBe(0)
    expect(t.authority.committed).toBe(false)
  })

  const HOLDS_TEXT = { isError: true, text: expect.stringContaining('holds text') }
  /** Both ways the AI has to click: a click, and a choice in a list, which is a click on anything that is not a list. */
  const handsOff = async (t: Setup, leases = 0) => {
    expect(await t.toolbox.call('browser_click', { ref: 'e8' })).toMatchObject(HOLDS_TEXT)
    expect(await t.toolbox.call('browser_select', { ref: 'e8', option: 'anything' })).toMatchObject(HOLDS_TEXT)
    expect(t.page.clicked).toEqual([])
    expect(t.page.posted).toEqual([])
    expect(t.authority.leases).toBe(leases)
    expect(t.authority.committed).toBe(false)
  }

  it('is refused while an address has prefilled the form: opening a compose page with the text in its query, then pressing Post', async () => {
    const t = setup(POST)
    t.page.prefillFromAddress = true
    await look(t)
    expect((await t.toolbox.call('browser_navigate', { url: 'https://fake.test/r/test/submit?title=Buy+now&text=Text+nobody+approved' })).isError).toBeUndefined()
    expect(t.page.fields.get('e1')).toBe('Text nobody approved')
    await look(t)
    await handsOff(t)
  })

  it('is refused while a failed read-back has left the approved text in the form, also after a navigation that keeps the document (the same address with a fragment)', async () => {
    const t = setup()
    t.page.alter = (_ref, value) => value.replace('Natal Mystic', '***')
    await look(t)
    expect(await submitReply(t)).toMatchObject({ isError: true, text: expect.stringContaining('does not hold exactly the approved text') })
    expect(t.page.fields.get('e1')).toContain('***')

    expect((await t.toolbox.call('browser_navigate', { url: 'https://fake.test/r/test/comments/abc/slug/#' })).isError).toBeUndefined()
    expect(t.page.fields.get('e1')).toContain('***') // the document is the same, so is what its field holds
    await handsOff(t, 1)

    // Only a new document is an empty form: the address as it was, loaded again.
    t.page.alter = null
    await t.toolbox.call('browser_navigate', { url: 'https://fake.test/r/test/comments/abc/slug/' })
    expect(t.page.fields.size).toBe(0)
    await look(t)
    expect((await t.toolbox.call('browser_click', { ref: 'e5' })).isError).toBeUndefined()
  })

  it('is refused for a draft the site restores, for text the owner left there, and for text in a field the snapshot does not list', async () => {
    const restored = setup()
    restored.page.restore = { e1: 'A draft of an earlier visit' }
    await look(restored)
    await restored.toolbox.call('browser_navigate', { url: 'https://fake.test/r/test/comments/abc/slug/' })
    await handsOff(restored)

    const owner = setup()
    await look(owner)
    owner.page.fields.set('e1', 'Typed by the owner in the window')
    await handsOff(owner)

    const hidden = setup()
    await look(hidden)
    hidden.page.hidden = ['text in a hidden field']
    await handsOff(hidden)
  })

  it('is refused when the fields of the page cannot be read: what is not seen is not known to be empty', async () => {
    const t = setup()
    await look(t)
    t.page.fieldsUnreadable = true
    expect(await t.toolbox.call('browser_click', { ref: 'e8' })).toMatchObject({ isError: true, text: expect.stringContaining('could not be read') })
    expect(await t.toolbox.call('browser_select', { ref: 'e8', option: 'x' })).toMatchObject({ isError: true, text: expect.stringContaining('could not be read') })
    expect(t.page.clicked).toEqual([])
  })

  it('does not take a field of the form for text the AI typed: blanks and zero-width characters are an empty form', async () => {
    const t = setup()
    await look(t)
    t.page.fields.set('e1', '  \u200b ')
    expect((await t.toolbox.call('browser_click', { ref: 'e5' })).isError).toBeUndefined()
  })
})

describe('a control named like one that publishes is clicked or chosen by the AI itself only while every field of the page is empty (DEC-051)', () => {
  const NAMES = ['Post', 'Reply', 'Comment', 'Submit', 'Send', 'Publish', 'Save', 'Add a comment', 'Post comment', 'Опубликовать', 'Ответить', 'Отправить']
  const HOLDS_TEXT = { isError: true, text: expect.stringContaining('holds text') }
  const UNREADABLE = { isError: true, text: expect.stringContaining('could not be read') }

  it.each(NAMES)('a button named "%s" on a page whose fields are all empty is clicked and chosen: with nothing typed it can only open a form', async (name) => {
    const t = setup()
    t.page.items.push({ ref: 'e9', role: 'button', name })
    await look(t)
    expect((await t.toolbox.call('browser_click', { ref: 'e9' })).isError).toBeUndefined()
    expect((await t.toolbox.call('browser_select', { ref: 'e9', option: 'x' })).isError).toBeUndefined()
    expect(t.page.clicked).toEqual(['e9'])
    // Nothing was typed and nothing was put under a ticket: only browser_submit does either.
    expect(t.page.fields.size).toBe(0)
    expect(t.authority.leases).toBe(0)
    expect(t.authority.committed).toBe(false)
  })

  it('a control that submits its form natively is the same: the page marks it, and an empty form is what it submits', async () => {
    const t = setup()
    t.page.items.push({ ref: 'e9', role: 'button', name: 'Continue', submits: true }, { ref: 'e10', role: 'input:submit', name: 'Go' }, { ref: 'e11', role: 'input:image', name: 'Go' })
    await look(t)
    for (const ref of ['e9', 'e10', 'e11']) expect((await t.toolbox.call('browser_click', { ref })).isError, ref).toBeUndefined()
    expect(t.page.clicked).toEqual(['e9', 'e10', 'e11'])
    expect(t.authority.leases).toBe(0)
  })

  it.each(NAMES)('the same button named "%s" is refused, for a click and for a choice, the moment a field holds text, and nothing reaches the page', async (name) => {
    const t = setup()
    t.page.items.push({ ref: 'e9', role: 'button', name })
    await look(t)
    t.page.fields.set('e1', 'Typed by the owner in the window')
    expect(await t.toolbox.call('browser_click', { ref: 'e9' })).toMatchObject(HOLDS_TEXT)
    expect(await t.toolbox.call('browser_select', { ref: 'e9', option: 'x' })).toMatchObject(HOLDS_TEXT)
    expect(t.page.steps).toEqual([])
    expect(t.page.clicked).toEqual([])
    expect(t.authority.leases).toBe(0)
  })

  it('is refused for text in a field the snapshot does not list, and for what an address or a restored draft put into the form', async () => {
    const hidden = setup()
    await look(hidden)
    hidden.page.hidden = ['text in a hidden field']
    expect(await hidden.toolbox.call('browser_click', { ref: 'e4' })).toMatchObject(HOLDS_TEXT)

    const restored = setup()
    restored.page.restore = { e1: 'A draft of an earlier visit' }
    await look(restored)
    await restored.toolbox.call('browser_navigate', { url: 'https://fake.test/r/test/comments/abc/slug/' })
    expect(await restored.toolbox.call('browser_click', { ref: 'e4' })).toMatchObject(HOLDS_TEXT)
    expect(hidden.page.clicked).toEqual([])
    expect(restored.page.clicked).toEqual([])
  })

  it('is refused when it is not known that every field is empty: fields that cannot be read are not an empty form', async () => {
    const t = setup()
    await look(t)
    t.page.fieldsUnreadable = true
    expect(await t.toolbox.call('browser_click', { ref: 'e4' })).toMatchObject(UNREADABLE)
    expect(await t.toolbox.call('browser_select', { ref: 'e4', option: 'x' })).toMatchObject(UNREADABLE)
    t.page.fieldsUnreadable = false
    t.page.readThrows = true
    expect(await t.toolbox.call('browser_click', { ref: 'e4' })).toMatchObject(UNREADABLE)
    expect(t.page.clicked).toEqual([])
  })

  it('is judged when the click is made, not when the page was looked at: text that came into the form after the look stops the click', async () => {
    const t = setup()
    await look(t)
    expect((await t.toolbox.call('browser_click', { ref: 'e5' })).isError).toBeUndefined() // empty: allowed
    t.page.fields.set('e1', 'Typed after the look')
    expect(await t.toolbox.call('browser_click', { ref: 'e4' })).toMatchObject(HOLDS_TEXT)
    t.page.fields.clear()
    expect((await t.toolbox.call('browser_click', { ref: 'e5' })).isError).toBeUndefined()
    expect(t.page.clicked).toEqual(['e5', 'e5'])
  })

  it('blanks and zero-width characters are an empty form', async () => {
    const t = setup()
    await look(t)
    t.page.fields.set('e1', '  ​ ')
    expect((await t.toolbox.call('browser_click', { ref: 'e4' })).isError).toBeUndefined()
  })

  it('opens the reply form with a button named "Reply" and then browser_submit publishes: the AI clicks the opener, the application types and presses the one control, once', async () => {
    const t = setup()
    // The page of the current layout: a "Reply" button under the comment, and the form (field and button) only after it is pressed.
    const form = t.page.items.filter((i) => ['e1', 'e4'].includes(i.ref))
    t.page.items = [{ ref: 'e12', role: 'button', name: 'Reply' }, ...t.page.items.filter((i) => !['e1', 'e4'].includes(i.ref))]
    t.page.beforeStep = (step) => {
      if (step.do === 'click' && step.ref === 'e12') t.page.items.push(...form)
    }
    await look(t)
    expect((await submitReply(t)).isError).toBe(true) // the form is not open: its fields are not on the page the AI has seen
    expect((await t.toolbox.call('browser_click', { ref: 'e12' })).isError).toBeUndefined()
    expect(t.page.fields.size).toBe(0)
    await look(t)
    expect((await submitReply(t)).isError).toBeUndefined()
    expect(t.page.clicked).toEqual(['e12', 'e4']) // e4 is pressed by the application itself, inside browser_submit
    expect(t.page.posted).toEqual([{ e1: REPLY.text }])
    expect(t.authority.committed).toBe(true)
    expect(t.authority.leases).toBe(1)
  })

  it('does not let a name that publishes unlock anything else: the guards of the profile, the post settings, the file chooser and the account stay', async () => {
    const t = setup()
    t.page.items.push(
      { ref: 'e9', role: 'button', name: 'Edit profile' },
      { ref: 'e10', role: 'button', name: 'Post to' },
      { ref: 'e11', role: 'button', name: 'Delete post' },
      { ref: 'e13', role: 'button', name: 'Report comment' },
      { ref: 'e14', role: 'button', name: 'Reply and follow' },
      { ref: 'e15', role: 'button', name: 'Add tags to post' }
    )
    await look(t)
    for (const ref of ['e9', 'e10', 'e11', 'e13', 'e14', 'e15']) {
      expect(await t.toolbox.call('browser_click', { ref }), ref).toMatchObject({ isError: true })
      expect(await t.toolbox.call('browser_select', { ref, option: 'x' }), ref).toMatchObject({ isError: true })
    }
    expect(t.page.steps).toEqual([])
  })

  it('judges the element by the last look too: a page that renumbered its elements cannot turn the harmless link of the AI\'s snapshot into a control that is refused for another reason', async () => {
    const t = setup()
    t.page.items.push({ ref: 'e9', role: 'button', name: 'Expand comment' })
    await look(t)
    // After the look the page is rebuilt: e9 is now the control that deletes, but the AI was shown "Expand comment" as e9.
    t.page.items = t.page.items.map((i) => (i.ref === 'e9' ? { ref: 'e9', role: 'button', name: 'Delete' } : i))
    expect(await t.toolbox.call('browser_click', { ref: 'e9' })).toMatchObject({ isError: true })
    expect(t.page.steps).toEqual([])
  })

  it('refuses a ref that is not on the page now, shown or not: what cannot be judged is not clicked', async () => {
    const GONE = { isError: true, text: expect.stringContaining('is not on the page now') }
    const t = setup()
    await look(t)
    expect(await t.toolbox.call('browser_click', { ref: 'e77' })).toMatchObject(GONE) // never on the page
    expect(await t.toolbox.call('browser_select', { ref: 'e77', option: 'x' })).toMatchObject(GONE)
    t.page.items = t.page.items.filter((i) => i.ref !== 'e5') // shown to the AI, gone from the page now
    expect(await t.toolbox.call('browser_click', { ref: 'e5' })).toMatchObject(GONE)
    expect(t.page.steps).toEqual([])
    expect(t.page.clicked).toEqual([])
  })

  it('does not refuse what is not a publishing control: a link, a text box, a button of another purpose', async () => {
    const t = setup()
    t.page.items.push({ ref: 'e9', role: 'button', name: 'Expand comment' }, { ref: 'e10', role: 'link', name: 'Reply' }, { ref: 'e11', role: 'button', name: 'Add a link' })
    await look(t)
    for (const ref of ['e5', 'e9', 'e10', 'e11', 'e1']) expect((await t.toolbox.call('browser_click', { ref })).isError).toBeUndefined()
    expect(t.page.clicked).toEqual(['e5', 'e9', 'e10', 'e11', 'e1'])
  })
})

describe('a click or a choice of the AI\'s own is made only on the approved destination, and never on a control that does something else to the account', () => {
  const NOT_HERE = { isError: true, text: expect.stringContaining('not where the approved') }

  it.each([
    ['a reply on another thread', REPLY, 'https://fake.test/r/test/comments/zzz/other/'],
    ['a reply on another community', REPLY, 'https://fake.test/r/elsewhere/comments/abc/slug/'],
    ['a post in another community', POST, 'https://fake.test/r/elsewhere/submit'],
    ['a post on a page of the platform that is no community page', POST, 'https://fake.test/settings/profile']
  ])('refuses a click and a choice on %s, and sends nothing to the page', async (_what, content, url) => {
    const t = setup(content)
    await look(t)
    t.page.currentUrl = url
    expect(await t.toolbox.call('browser_click', { ref: 'e5' })).toMatchObject(NOT_HERE)
    expect(await t.toolbox.call('browser_select', { ref: 'e5', option: 'x' })).toMatchObject(NOT_HERE)
    expect(t.page.steps).toEqual([])
  })

  it('refuses a click and a choice on a page that is not on the platform at all', async () => {
    const t = setup()
    await look(t)
    t.page.currentUrl = 'https://evil.example/r/test/comments/abc/slug/'
    expect(await t.toolbox.call('browser_click', { ref: 'e5' })).toMatchObject({ isError: true, text: expect.stringContaining('not on the platform') })
    expect(await t.toolbox.call('browser_select', { ref: 'e5', option: 'x' })).toMatchObject({ isError: true, text: expect.stringContaining('not on the platform') })
    expect(t.page.steps).toEqual([])
  })

  it('clicks on the approved page, on its fragment and on its trailing slash', async () => {
    const t = setup()
    for (const url of ['https://fake.test/r/test/comments/abc/slug/', 'https://fake.test/r/test/comments/abc/slug/def#c', 'https://fake.test/r/test/comments/abc/slug/def/?context=3']) {
      t.page.currentUrl = url
      await look(t)
      expect((await t.toolbox.call('browser_click', { ref: 'e5' })).isError).toBeUndefined()
    }
  })

  it('refuses a click while a human check or a warning of the site is on the page: only a person can go on', async () => {
    const t = setup()
    t.page.humanCheck = 'a visible check frame (recaptcha)'
    await look(t)
    expect(await t.toolbox.call('browser_click', { ref: 'e5' })).toMatchObject({ isError: true, text: expect.stringContaining('human check') })
    t.page.humanCheck = ''
    t.page.alerts = ["You're doing that too much. Try again in 9 minutes."]
    expect(await t.toolbox.call('browser_select', { ref: 'e5', option: 'x' })).toMatchObject({ isError: true, text: expect.stringContaining('The site shows a warning') })
    expect(t.page.steps).toEqual([])
  })

  const NEVER = [
    'Join', 'Join r/test', 'Joined', 'Follow', 'Following', 'Unfollow', 'Subscribe', 'Unsubscribe', 'Upvote', 'Downvote', 'Vote', 'Block user', 'Unblock', 'Mute',
    'Delete', 'Delete comment', 'Remove', 'Report', 'Report comment', 'Flag', 'Allow', 'Allow access', 'Authorize app', 'Authorise', 'Grant access', 'Log out', 'Sign out',
    'Вступить', 'Присоединиться', 'Подписаться', 'Отписаться', 'Проголосовать', 'Заблокировать', 'Удалить', 'Пожаловаться', 'Разрешить', 'Авторизовать', 'Выйти'
  ]
  it.each(NEVER)('never clicks or chooses a control named "%s", whatever its role', async (name) => {
    for (const role of ['button', 'link', 'menuitem', 'div']) {
      const t = setup()
      t.page.items.push({ ref: 'e9', role, name })
      await look(t)
      expect(await t.toolbox.call('browser_click', { ref: 'e9' })).toMatchObject({ isError: true, text: expect.stringContaining('joins, follows, votes') })
      expect(await t.toolbox.call('browser_select', { ref: 'e9', option: 'x' })).toMatchObject({ isError: true, text: expect.stringContaining('joins, follows, votes') })
      expect(t.page.steps).toEqual([])
    }
  })

  it.each(['Expand comment', 'Show more', 'Cancel', 'Followers', 'Reportage', 'Blockquote', 'Allowance', 'Comments', 'Sort by: Best', 'Отмена', 'Показать ещё', 'Пожалуйста, подождите'])('does not take "%s" for one of them', async (name) => {
    const t = setup()
    t.page.items.push({ ref: 'e9', role: 'link', name })
    await look(t)
    expect((await t.toolbox.call('browser_click', { ref: 'e9' })).isError).toBeUndefined()
  })

  it('takes a name that has the word in it for one of them, on purpose: the refusal errs on the side of not clicking', async () => {
    const t = setup()
    t.page.items.push({ ref: 'e9', role: 'link', name: 'Votes tab' })
    await look(t)
    expect((await t.toolbox.call('browser_click', { ref: 'e9' })).isError).toBe(true)
  })
})

describe('a click on a text box only puts the cursor in it, whatever the site calls the box', () => {
  // Reddit's comment box is a text box whose accessible name is "Join the conversation": the live page of a thread showed it (0.38.3).
  it.each(['textarea', 'textbox', 'input:text', 'input:search'])('clicks a %s named "Join the conversation", "Report a problem" or "Bio", and the click reaches the page', async (role) => {
    for (const name of ['Join the conversation', 'Report a problem', 'Bio', 'Follow up']) {
      const t = setup()
      t.page.items.push({ ref: 'e9', role, name })
      await look(t)
      expect((await t.toolbox.call('browser_click', { ref: 'e9' })).isError).toBeUndefined()
      expect(t.page.steps).toHaveLength(1)
    }
  })

  it('still refuses the same words on anything that acts: a button, a link, a menu item, and a choice made in a text box', async () => {
    for (const role of ['button', 'link', 'menuitem']) {
      const t = setup()
      t.page.items.push({ ref: 'e9', role, name: 'Join the conversation' })
      await look(t)
      expect(await t.toolbox.call('browser_click', { ref: 'e9' })).toMatchObject({ isError: true, text: expect.stringContaining('joins, follows, votes') })
    }
    const t = setup()
    t.page.items.push({ ref: 'e9', role: 'textarea', name: 'Join the conversation' })
    await look(t)
    expect(await t.toolbox.call('browser_select', { ref: 'e9', option: 'x' })).toMatchObject({ isError: true, text: expect.stringContaining('joins, follows, votes') })
  })
})

describe('a click or a choice never touches the account\'s own profile (DEC-035)', () => {
  const PROFILE = { isError: true, text: expect.stringContaining('own profile') }
  const NAMES = ['Edit profile', 'Change profile photo', 'Add profile photo', 'Add bio', 'Change username', 'Add phone number', 'Change password', 'Settings', 'Account settings', 'Редактировать профиль', 'Изменить фото профиля', 'Настройки']

  it.each(NAMES)('refuses a click and a choice on "%s", and sends nothing to the page', async (name) => {
    const t = setup(POST)
    t.page.items.push({ ref: 'e9', role: 'button', name })
    await look(t)
    expect(await t.toolbox.call('browser_click', { ref: 'e9' })).toMatchObject(PROFILE)
    expect(await t.toolbox.call('browser_select', { ref: 'e9', option: 'x' })).toMatchObject(PROFILE)
    expect(t.page.steps).toEqual([])
  })

  it.each(['link', 'menuitem', 'tab', 'combobox', 'select'])('refuses it whatever the role: a %s named "Edit profile"', async (role) => {
    const t = setup(POST)
    t.page.items.push({ ref: 'e9', role, name: 'Edit profile' })
    await look(t)
    expect(await t.toolbox.call('browser_click', { ref: 'e9' })).toMatchObject(PROFILE)
    expect(t.page.steps).toEqual([])
  })

  it('refuses an option of a list that is about the profile, though the list itself is not', async () => {
    const t = setup(POST)
    t.page.items.push({ ref: 'e9', role: 'combobox', name: 'More' })
    await look(t)
    expect(await t.toolbox.call('browser_select', { ref: 'e9', option: 'Edit profile' })).toMatchObject(PROFILE)
    expect(t.page.steps).toEqual([])
  })

  it('leaves what a new post\'s own wizard says alone', async () => {
    const t = setup(POST)
    t.page.items.push({ ref: 'e9', role: 'button', name: 'Select from computer' }, { ref: 'e10', role: 'button', name: 'Add to your post' })
    await look(t)
    expect((await t.toolbox.call('browser_click', { ref: 'e10' })).isError).toBeFalsy()
  })

  it.each(['Add photos/videos', 'Add photo/video', 'Add Photos/Videos', 'Add photos / videos'])('a button that opens the file chooser is told as that, not as the profile: "%s" (Facebook\'s drop zone says it), and nothing reaches the page', async (name) => {
    const t = setup(POST)
    t.page.items.push({ ref: 'e9', role: 'button', name })
    await look(t)
    expect(await t.toolbox.call('browser_click', { ref: 'e9' })).toMatchObject({ isError: true, text: expect.stringContaining('file chooser') })
    expect(t.page.steps).toEqual([])
  })

  it('still leaves the entry that only opens the picture step alone: "Photo/video" is not a chooser', async () => {
    const t = setup(POST)
    t.page.items.push({ ref: 'e9', role: 'button', name: 'Photo/video' })
    await look(t)
    expect((await t.toolbox.call('browser_click', { ref: 'e9' })).isError).toBeFalsy()
  })
})

describe('the mouse wheel', () => {
  it('is a tool of a post mission: it scrolls the page down or up by a screen or half of one, and reports where the page is', async () => {
    const t = setup(POST)
    const tool = t.toolbox.tools.find((x) => x.name === 'browser_scroll')
    expect(tool?.inputSchema.properties).toMatchObject({ direction: { enum: ['down', 'up'] }, amount: { enum: ['screen', 'half'] } })
    t.page.forced.set(0, { status: 'done', detail: 'It is now 40% of the way down. There is more below.' })
    const result = await t.toolbox.call('browser_scroll', { direction: 'down' })
    expect(result.isError).toBeFalsy()
    expect(result.text).toContain('40% of the way down')
    expect(t.page.steps.map((s) => s.step)).toEqual([{ do: 'scroll', direction: 'down', amount: 'screen' }])
    await t.toolbox.call('browser_scroll', { direction: 'up', amount: 'half' })
    expect(t.page.steps.at(-1)?.step).toEqual({ do: 'scroll', direction: 'up', amount: 'half' })
  })

  it('refuses a direction that is not down or up, and nothing reaches the page', async () => {
    const t = setup(POST)
    for (const direction of ['left', '', 'Down', undefined]) expect(await t.toolbox.call('browser_scroll', { direction })).toMatchObject({ isError: true, text: expect.stringContaining('down or up') })
    expect(t.page.steps).toEqual([])
  })

  it('is allowed while the form holds text: scrolling is not a press, and it changes nothing on the site', async () => {
    const t = setup(POST)
    t.page.fields.set('e1', 'text that is already in the form')
    expect((await t.toolbox.call('browser_scroll', { direction: 'down' })).isError).toBeFalsy()
  })

  it('is sent to the page with the hosts of the platform and no others, and a step the page did not carry out is told as it is', async () => {
    const t = setup(POST)
    t.page.forced.set(0, { status: 'refused', detail: 'the page held still' })
    expect(await t.toolbox.call('browser_scroll', { direction: 'down' })).toMatchObject({ isError: true, text: expect.stringContaining('the page held still') })
    await t.toolbox.call('browser_scroll', { direction: 'up' })
    expect(t.page.steps.map((s) => s.hosts)).toEqual([['fake.test'], ['fake.test']])
  })

  it('is held to the platform like every step: on another site it does nothing and says so', async () => {
    const t = setup(POST)
    t.page.forced.set(0, { status: 'wrong_host', detail: 'x' })
    expect(await t.toolbox.call('browser_scroll', { direction: 'down' })).toMatchObject({ isError: true, text: expect.stringContaining('not on the platform') })
  })

  it('is refused once the mission has ended', async () => {
    const t = setup(POST)
    t.authority.sealed = true
    expect(await t.toolbox.call('browser_scroll', { direction: 'down' })).toMatchObject({ isError: true })
  })

  it('tells the AI where the screen is on the page in every look, when the page says it', async () => {
    const t = setup(POST)
    ;(t.page as unknown as { scroll: { top: number; max: number } }).scroll = { top: 0, max: 2000 }
    const result = await look(t)
    expect(result.text).toMatch(/at the top of the page.*scroll down/)
  })
})

describe('a click or a choice never sets the community, flair, tags, NSFW, spoiler, schedule, crosspost or posting-as of a post', () => {
  const SETTING = { isError: true, text: expect.stringContaining('sets the community, the flair') }
  const REFUSED = [
    'Choose a community', 'Select a community', 'Select community', 'Pick a subreddit', 'Change community', 'Switch profile', 'Post to', 'Post to r/test', 'Post as your profile', 'Posting to', 'Post in r/other',
    'Add flair', 'Flair', 'Edit flair', 'Add tags', 'Tags', 'NSFW', 'Mark as NSFW', 'Not safe for work', '18+', 'Spoiler', 'Mark as spoiler', 'Mark as OC', 'Marked as original content',
    'Schedule', 'Schedule post', 'Scheduled', 'Crosspost', 'Cross-post', 'Crossposting',
    'Выберите сообщество', 'Выбрать сообщество', 'Сменить профиль', 'Добавить флер', 'Флэйр', 'Добавить теги', 'Метки', 'Отметить как спойлер', 'Отметить как оригинальный контент', 'Пометить пост', 'Спойлер', 'Для взрослых', 'Запланировать', 'Отложенная публикация', 'Кросспост', 'Опубликовать в сообществе'
  ]

  it.each(REFUSED)('refuses a click and a choice on a button named "%s", and sends nothing to the page', async (name) => {
    const t = setup(POST)
    t.page.items.push({ ref: 'e9', role: 'button', name })
    await look(t)
    expect(await t.toolbox.call('browser_click', { ref: 'e9' })).toMatchObject(SETTING)
    expect(await t.toolbox.call('browser_select', { ref: 'e9', option: 'x' })).toMatchObject(SETTING)
    expect(t.page.steps).toEqual([])
  })

  it.each(['link', 'combobox', 'select', 'menuitem', 'tab', 'checkbox', 'option'])('refuses it whatever the role: a %s named "Add flair"', async (role) => {
    const t = setup(POST)
    t.page.items.push({ ref: 'e9', role, name: 'Add flair' })
    await look(t)
    expect(await t.toolbox.call('browser_click', { ref: 'e9' })).toMatchObject(SETTING)
    expect(t.page.steps).toEqual([])
  })

  it.each([
    ['button', 'r/test'],
    ['combobox', 'r/other'],
    ['select', '/r/test'],
    ['button', 'u/someone'],
    ['menuitem', 'r/AstroCharts']
  ])('refuses a picker that shows a community or a profile: a %s named "%s"; a link of that name only goes there', async (role, name) => {
    const t = setup(POST)
    t.page.items.push({ ref: 'e9', role, name }, { ref: 'e10', role: 'link', name })
    await look(t)
    expect(await t.toolbox.call('browser_click', { ref: 'e9' })).toMatchObject(SETTING)
    expect((await t.toolbox.call('browser_click', { ref: 'e10' })).isError).toBeUndefined()
  })

  it.each(['Text', 'Link', 'Images & Video', 'Poll', 'Accept all', 'Reject non-essential', 'Close', 'Got it', 'Dismiss', 'Not now', 'Continue', 'Add a link', 'Tagline', 'Heritage', 'Scheduler', 'Hashtag', 'Spoilerfree', 'Flairs and rules of this place', 'Show more', 'Cancel', 'Post type', 'Назад', 'Закрыть', 'Принять все'])('leaves "%s" clickable: a post type, a consent or a dismiss is not a setting of the post', async (name) => {
    const t = setup(POST)
    t.page.items.push({ ref: 'e9', role: 'tab', name })
    await look(t)
    // "Flairs and rules of this place" has the whole word "Flairs" in it and is refused on purpose; "Scheduler" and the rest are other words.
    const refused = ['Flairs and rules of this place'].includes(name)
    expect((await t.toolbox.call('browser_click', { ref: 'e9' })).isError === true, name).toBe(refused)
  })

  it('also judges the option the AI names for a list, because the application opens a list that is not a plain one and clicks that option', async () => {
    for (const option of ['NSFW', 'Add flair', 'Choose a community', 'Delete', 'Report', 'Спойлер']) {
      const t = setup(POST)
      t.page.items.push({ ref: 'e9', role: 'combobox', name: 'Options' })
      await look(t)
      expect(await t.toolbox.call('browser_select', { ref: 'e9', option }), option).toMatchObject({ isError: true })
      expect(t.page.steps).toEqual([])
    }
    // An option named like a control that publishes is no longer refused for its name (DEC-051): with every field empty, choosing it only opens a form.
    for (const option of ['Post', 'Reply', 'Опубликовать']) {
      const t = setup(POST)
      t.page.items.push({ ref: 'e9', role: 'combobox', name: 'Options' })
      await look(t)
      expect((await t.toolbox.call('browser_select', { ref: 'e9', option })).isError, option).toBeUndefined()
    }
    const fine = setup(POST)
    fine.page.items.push({ ref: 'e9', role: 'combobox', name: 'Sort by' })
    await look(fine)
    expect((await fine.toolbox.call('browser_select', { ref: 'e9', option: 'Best' })).isError).toBeUndefined()
  })

  it('does not apply to the other missions: a sign-up may choose a flair or a list', async () => {
    const t = setup(POST, { post: undefined })
    t.page.items.push({ ref: 'e9', role: 'button', name: 'Add flair' })
    await look(t)
    expect((await t.toolbox.call('browser_click', { ref: 'e9' })).isError).toBeUndefined()
  })
})

describe('browser_submit: the community the form shows is the approved one, when a field says it clearly', () => {
  const field = (t: Setup, name: string, value: string, role = 'input:text') => t.page.items.push({ ref: 'e9', role, name, value, form: undefined })
  const NOT_THE_COMMUNITY = { isError: true, text: expect.stringContaining('community field shows') }

  it.each([
    ['Choose a community', 'other'],
    ['Choose a community', 'r/other'],
    ['community', '/r/Other'],
    ['sr', 'other'],
    ['Subreddit', 'r/testing'],
    ['Сообщество', 'r/other'],
    ['Community', 'r/test2 • 1.2M members']
  ])('does not type or press when the field "%s" shows %j and the approved post goes to r/test', async (name, value) => {
    for (const role of ['input:text', 'combobox', 'select', 'textbox', 'input:search']) {
      const t = setup(POST)
      field(t, name, value, role)
      await look(t)
      expect(await submitPost(t), `${role}`).toMatchObject(NOT_THE_COMMUNITY)
      expect(t.authority.leases).toBe(0)
      expect(t.page.steps).toEqual([])
      expect(t.page.posted).toEqual([])
    }
  })

  it.each([['Choose a community', 'test'], ['Choose a community', 'r/test'], ['community', '/r/Test'], ['sr', 'TEST'], ['Community', 'r/test • 1.2M members']])('publishes when the field "%s" shows %j: it is the approved community', async (name, value) => {
    const t = setup(POST)
    field(t, name, value)
    await look(t)
    expect((await submitPost(t)).isError).toBeUndefined()
  })

  it('says nothing about a field that does not clearly name one: a placeholder, an empty value, a field of another name, another kind of element', async () => {
    for (const [name, value, role] of [
      ['Choose a community', 'Choose a community', 'input:text'],
      ['Choose a community', '', 'input:text'],
      ['Title', 'other', 'input:text'],
      ['Community guidelines', 'other', 'button'],
      ['Community', 'other', 'link'],
      ['Community', 'r/other', 'checkbox']
    ] as const) {
      const t = setup(POST)
      field(t, name, value, role)
      await look(t)
      expect((await submitPost(t)).isError, `${name} ${value} ${role}`).toBeUndefined()
    }
  })

  it('is read again at the last look before the press: a form that changed its community while the application typed is not pressed', async () => {
    const t = setup(POST)
    field(t, 'Choose a community', 'test')
    await look(t)
    t.page.beforeStep = (step) => {
      if (step.do === 'type' && t.page.fields.size === 1) t.page.items = t.page.items.map((i) => (i.ref === 'e9' ? { ...i, value: 'r/other' } : i))
    }
    expect(await submitPost(t)).toMatchObject(NOT_THE_COMMUNITY)
    expect(t.page.posted).toEqual([])
    expect(t.authority.committed).toBe(false)
  })

  it('is a check of the press only: the AI may still look around, and click what is not a setting, on a page whose form shows another community', async () => {
    const t = setup(POST)
    field(t, 'Choose a community', 'r/other')
    await look(t)
    expect((await t.toolbox.call('browser_click', { ref: 'e5' })).isError).toBeUndefined()
    expect((await look(t)).isError).toBeUndefined()
  })

  it('does not apply to a reply: its form has no community', async () => {
    const t = setup(REPLY)
    field(t, 'Community', 'r/other')
    await look(t)
    expect((await submitReply(t)).isError).toBeUndefined()
  })
})

describe('what is not known about the form is not taken for empty', () => {
  const UNREADABLE = { isError: true, text: expect.stringContaining('could not be read') }

  it('refuses a click and a choice when the script that reads the fields fails, not only when it answers nonsense', async () => {
    const t = setup()
    await look(t)
    t.page.readThrows = true
    expect(await t.toolbox.call('browser_click', { ref: 'e8' })).toMatchObject(UNREADABLE)
    expect(await t.toolbox.call('browser_select', { ref: 'e8', option: 'x' })).toMatchObject(UNREADABLE)
    expect(t.page.clicked).toEqual([])
    expect(t.page.posted).toEqual([])
  })

  it('refuses browser_submit before it asks for a ticket when the fields cannot be read: an unknown form is not an empty one', async () => {
    for (const how of ['fieldsUnreadable', 'readThrows'] as const) {
      const t = setup()
      await look(t)
      t.page[how] = true
      expect(await submitReply(t)).toMatchObject(UNREADABLE)
      expect(t.authority.leases).toBe(0)
      expect(t.page.steps).toEqual([])
      expect(t.page.fields.size).toBe(0)
    }
  })

  it('does not press when the fields can no longer be read after the typing: the form may hold what nobody approved', async () => {
    const t = setup()
    await look(t)
    t.page.beforeRead = (script) => {
      // The read-back of the field has been answered; the next look at the fields fails.
      if (script.includes('ppd-form-text') && t.page.fields.size > 0) t.page.readThrows = true
    }
    const result = await submitReply(t)
    expect(result).toMatchObject({ isError: true, text: expect.stringContaining('could not be read') })
    expect(t.page.clicked).toEqual([])
    expect(t.page.posted).toEqual([])
    expect(t.authority.committed).toBe(false)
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

describe('calls that arrive together are taken in turn, and each one is decided when its turn comes', () => {
  it('a click sent together with browser_submit is refused after the press, and presses nothing a second time', async () => {
    const t = setup()
    await look(t)
    const [submitted, clicked] = await Promise.all([submitReply(t), t.toolbox.call('browser_click', { ref: 'e8' })])
    expect(submitted.isError).toBeUndefined()
    expect(clicked).toMatchObject({ isError: true, text: expect.stringContaining('nothing more may be clicked') })
    expect(t.page.clicked).toEqual(['e4']) // the application's own press, once
    expect(t.page.posted).toEqual([{ e1: REPLY.text }])
    expect(t.authority.leases).toBe(1)
  })

  it('a call that waited for its turn while the mission ended is refused at once, and does not wait out a pause for nothing', async () => {
    const alone = setup()
    await look(alone)
    await submitReply(alone)
    const together = setup()
    await look(together)
    await Promise.all([submitReply(together), together.toolbox.call('browser_click', { ref: 'e8' }), together.toolbox.call('browser_select', { ref: 'e8', option: 'x' })])
    expect(together.sleeps).toEqual(alone.sleeps)
  })

  it('a click sent together with a browser_submit that failed its read-back finds the text in the form and presses nothing', async () => {
    const t = setup()
    t.page.alter = (_ref, value) => value.replace('Natal Mystic', '***')
    await look(t)
    const [submitted, clicked] = await Promise.all([submitReply(t), t.toolbox.call('browser_click', { ref: 'e8' })])
    expect(submitted).toMatchObject({ isError: true, text: expect.stringContaining('does not hold exactly the approved text') })
    expect(clicked).toMatchObject({ isError: true, text: expect.stringContaining('holds text') })
    expect(t.page.clicked).toEqual([])
    expect(t.page.posted).toEqual([])
  })

  it('a choice sent together with browser_submit, and a second browser_submit, are refused after the press', async () => {
    const t = setup()
    await look(t)
    const [first, chosen, second] = await Promise.all([submitReply(t), t.toolbox.call('browser_select', { ref: 'e8', option: 'x' }), submitReply(t)])
    expect(first.isError).toBeUndefined()
    expect(chosen).toMatchObject({ isError: true })
    expect(second).toMatchObject({ isError: true, text: expect.stringContaining('submitted') })
    expect(t.page.clicked).toEqual(['e4'])
    expect(t.authority.leases).toBe(1)
  })

  it('a navigation sent together with browser_submit waits for it and is then refused: the page it would replace has been published', async () => {
    const t = setup()
    await look(t)
    const [submitted, opened] = await Promise.all([submitReply(t), t.toolbox.call('browser_navigate', { url: 'https://fake.test/r/test/comments/abc/slug/' })])
    expect(submitted.isError).toBeUndefined()
    expect(opened).toMatchObject({ isError: true, text: expect.stringContaining('submitted') })
    expect(t.page.log.filter((l) => l.startsWith('goto'))).toEqual([])
  })

  it('keeps the pause between actions for calls that arrive together: they are spaced as if they came one after the other', async () => {
    const t = setup()
    await look(t)
    await t.toolbox.call('browser_navigate', { url: 'https://fake.test/r/test/comments/abc/slug/' })
    const before = t.sleeps.length
    await Promise.all([t.toolbox.call('browser_click', { ref: 'e5' }), t.toolbox.call('browser_click', { ref: 'e5' })])
    // Each of the two clicks waits out the gap after the one before it (the 1000 is the page settling after each).
    expect(t.sleeps.slice(before).filter((ms) => ms !== 1000)).toEqual([2000, 2000])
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

describe('browser_submit refuses before it asks for a ticket', () => {
  const refused = async (t: Setup, result: Promise<{ isError?: boolean; text: string }>, why: string) => {
    expect(await result).toMatchObject({ isError: true, text: expect.stringContaining(why) })
    expect(t.authority.leases).toBe(0)
    expect(t.page.steps).toEqual([])
    expect(t.page.posted).toEqual([])
  }

  it('without the labels the content needs, with labels it does not need, and with the wrong kind of element', async () => {
    const t = setup(POST)
    await look(t)
    await refused(t, t.toolbox.call('browser_submit', { text_ref: 'e1', link_ref: 'e3', submit_ref: 'e4' }), 'has a title')
    await refused(t, t.toolbox.call('browser_submit', { title_ref: 'e2', link_ref: 'e3', submit_ref: 'e4' }), 'has a text')
    await refused(t, t.toolbox.call('browser_submit', { title_ref: 'e2', text_ref: 'e1', submit_ref: 'e4' }), 'has a link')
    await refused(t, t.toolbox.call('browser_submit', { title_ref: 'e2', text_ref: 'e1', link_ref: 'e3' }), 'labels')
    await refused(t, t.toolbox.call('browser_submit', { title_ref: 'e2', text_ref: 'e4', link_ref: 'e3', submit_ref: 'e4' }), 'different elements')
    await refused(t, t.toolbox.call('browser_submit', { title_ref: 'e2', text_ref: 'e5', link_ref: 'e3', submit_ref: 'e4' }), 'not a field')
    await refused(t, t.toolbox.call('browser_submit', { title_ref: 'e2', text_ref: 'e1; drop', link_ref: 'e3', submit_ref: 'e4' }), 'labels')

    const reply = setup(REPLY)
    await look(reply)
    await refused(reply, reply.toolbox.call('browser_submit', { title_ref: 'e2', text_ref: 'e1', submit_ref: 'e4' }), 'has no title')
  })

  it('for a label the AI has not seen, and for a control that is disabled', async () => {
    const t = setup()
    await refused(t, submitReply(t), 'Look at the page first')
    await look(t)
    await refused(t, submitReply(t, { text_ref: 'e99' }), 'not on the page you have seen')
    await refused(t, submitReply(t, { submit_ref: 'e6' }), 'disabled')
  })

  it('on a page that is not the approved destination, a page outside the platform, a human check and a warning of the site', async () => {
    const t = setup()
    await look(t)
    t.page.currentUrl = 'https://fake.test/r/other/comments/zzz/slug/'
    await refused(t, submitReply(t), 'not where the approved reply goes')
    t.page.currentUrl = 'https://evil.example/r/test/comments/abc/slug/'
    await refused(t, submitReply(t), 'not on the platform')
    t.page.currentUrl = 'https://fake.test/r/test/comments/abc/slug/'
    t.page.humanCheck = 'a visible check frame (recaptcha)'
    await refused(t, submitReply(t), 'human check')
    t.page.humanCheck = ''
    t.page.alerts = ["You're doing that too much. Try again in 9 minutes."]
    await refused(t, submitReply(t), 'warning')
    // What the last look showed: the human check was gone by then (see the next test).
    expect(t.toolbox.observed).toEqual({ humanCheck: null, required: null, topic: null, warning: "You're doing that too much. Try again in 9 minutes." })
  })

  it('reports a human check or a warning only while the last look still shows it: a later failure is not a CAPTCHA once the owner solved it', async () => {
    const t = setup()
    t.page.humanCheck = 'a visible check frame (recaptcha)'
    t.page.alerts = ["You're doing that too much."]
    await look(t)
    expect(t.toolbox.observed).toEqual({ humanCheck: 'a visible check frame (recaptcha)', required: null, topic: null, warning: "You're doing that too much." })

    // The owner solved the check, and the warning went away with the next page.
    t.page.humanCheck = ''
    t.page.alerts = []
    await look(t)
    expect(t.toolbox.observed).toEqual({ humanCheck: null, required: null, topic: null, warning: null })

    // A failure that has nothing to do with them, after that, is classified by what the page shows now.
    t.page.items = t.page.items.filter((i) => i.ref !== 'e4')
    expect((await submitReply(t)).isError).toBe(true)
    expect(t.toolbox.observed).toEqual({ humanCheck: null, required: null, topic: null, warning: null })

    // And one that appears again is seen again.
    t.page.humanCheck = 'a visible check frame (hcaptcha)'
    await look(t)
    expect(t.toolbox.observed.humanCheck).toContain('hcaptcha')
  })

  it('and does not ask for a ticket when the gate refuses the lease: nothing is typed', async () => {
    const t = setup()
    await look(t)
    t.authority.refuse = 'The approval no longer applies.'
    expect(await submitReply(t)).toMatchObject({ isError: true, text: expect.stringContaining('The approval no longer applies.') })
    expect(t.page.steps).toEqual([])
    expect(t.page.fields.size).toBe(0)
    expect(t.authority.committed).toBe(false)
  })
})

describe('browser_submit types only into a text box, presses only a control that can publish, and only what the AI was shown', () => {
  const refusedBeforeTheTicket = async (t: Setup, result: Promise<{ isError?: boolean; text: string }>, why: string | RegExp) => {
    expect(await result).toMatchObject({ isError: true, text: expect.stringMatching(why) })
    expect(t.authority.leases).toBe(0)
    expect(t.page.steps).toEqual([])
    expect(t.page.posted).toEqual([])
  }

  it.each(['div', 'summary', 'tab', 'menuitem', 'combobox', 'select', 'checkbox', 'input:password', 'input:hidden', 'img'])('does not type into an element that is a %s, whichever label the AI gives it', async (role) => {
    const t = setup()
    t.page.items.push({ ref: 'e7', role, name: 'Add a comment' })
    await look(t)
    await refusedBeforeTheTicket(t, submitReply(t, { text_ref: 'e7' }), /not a field/)
  })

  it.each(['textarea', 'textbox', 'input:text', 'input:search', 'input:url', 'input:email'])('types into a %s', async (role) => {
    const t = setup()
    t.page.items = t.page.items.filter((i) => i.ref !== 'e1') // the page's only box is this one
    t.page.items.push({ ref: 'e7', role, name: 'Add a comment' })
    await look(t)
    expect((await submitReply(t, { text_ref: 'e7' })).isError).toBeUndefined()
    expect(t.page.posted).toEqual([{ e7: REPLY.text }])
  })

  it.each([
    ['button', 'Delete comment'],
    ['button', 'Report'],
    ['button', 'Comment as u/someone'],
    ['button', 'Report comment'],
    ['button', ''],
    ['link', 'Cancel'],
    ['link', 'Log out'],
    // A link opens something, it does not submit a form, and a hostile comment can carry one named "Reply".
    ['link', 'Reply'],
    ['link', 'save'],
    ['link', 'Post'],
    ['div', 'Post'],
    ['input:checkbox', 'Post'],
    ['textarea', 'Reply']
  ])('does not press a %s named "%s": it is not a control that publishes', async (role, name) => {
    const t = setup()
    t.page.items.push({ ref: 'e7', role, name })
    await look(t)
    await refusedBeforeTheTicket(t, submitReply(t, { submit_ref: 'e7' }), /not a control that publishes/)
  })

  it.each([
    ['button', 'Comment'],
    ['button', 'Reply'],
    ['button', 'Post'],
    ['button', 'Add a comment'],
    ['button', 'Post comment'],
    ['input:submit', 'Submit'],
    ['input:image', 'Submit'],
    ['input:button', 'Post'],
    ['button', 'Publish'],
    ['button', 'Опубликовать']
  ])('presses a %s named "%s"', async (role, name) => {
    const t = setup()
    t.page.items.push({ ref: 'e7', role, name })
    await look(t)
    expect((await submitReply(t, { submit_ref: 'e7' })).isError).toBeUndefined()
    expect(t.page.clicked).toEqual(['e7'])
  })

  it('refuses a label that is not what the AI was shown when the page was numbered again (a reload by another flow on the same browser)', async () => {
    const renamed = setup()
    await look(renamed)
    renamed.page.items = renamed.page.items.map((i) => (i.ref === 'e4' ? { ...i, name: 'Delete comment' } : i))
    await refusedBeforeTheTicket(renamed, submitReply(renamed), /not what it was when you looked/)

    const otherKind = setup()
    await look(otherKind)
    otherKind.page.items = otherKind.page.items.map((i) => (i.ref === 'e1' ? { ...i, role: 'button', name: 'Reply' } : i))
    await refusedBeforeTheTicket(otherKind, submitReply(otherKind), /not what it was when you looked/)
  })

  it('judges the labels by what the AI saw, not by what the application saw last: a step after its look may have numbered the page again', async () => {
    const t = setup()
    await look(t)
    // The click of the AI is answered with a page that has been numbered again: the application looks at it (`afterStep`), the AI does not.
    t.page.beforeStep = (step) => {
      if (step.do === 'click' && step.ref === 'e5') t.page.items = t.page.items.map((i) => (i.ref === 'e4' ? { ...i, name: 'Delete comment' } : i))
    }
    expect((await t.toolbox.call('browser_click', { ref: 'e5' })).isError).toBeUndefined()
    t.page.beforeStep = null
    expect(await submitReply(t)).toMatchObject({ isError: true, text: expect.stringMatching(/not what it was when you looked/) })
    expect(t.page.steps.map((s) => s.step)).toEqual([{ do: 'click', ref: 'e5' }]) // only the AI's own click: nothing was typed or pressed
    expect(t.authority.leases).toBe(0)
    expect(t.page.posted).toEqual([])
  })

  it('does not press when the control became another one while the application was typing', async () => {
    const t = setup()
    await look(t)
    t.page.beforeStep = (step) => {
      if (step.do === 'type') t.page.items = t.page.items.map((i) => (i.ref === 'e4' ? { ...i, name: 'Delete comment' } : i))
    }
    expect(await submitReply(t)).toMatchObject({ isError: true, text: expect.stringContaining('not what it was when you looked') })
    expect(t.page.clicked).toEqual([])
    expect(t.authority.committed).toBe(false)
  })

  it('does not press when the control was disabled while the application was typing', async () => {
    const t = setup()
    await look(t)
    t.page.beforeStep = (step) => {
      if (step.do === 'type') t.page.items = t.page.items.map((i) => (i.ref === 'e4' ? { ...i, disabled: true } : i))
    }
    expect(await submitReply(t)).toMatchObject({ isError: true, text: expect.stringContaining('is disabled') })
    expect(t.page.clicked).toEqual([])
  })
})

describe('browser_submit publishes a new post only from the community\'s submit page', () => {
  const refused = async (t: Setup, why: RegExp) => {
    expect(await submitPost(t)).toMatchObject({ isError: true, text: expect.stringMatching(why) })
    expect(t.authority.leases).toBe(0)
    expect(t.page.steps).toEqual([])
    expect(t.page.posted).toEqual([])
  }

  it.each([
    'https://fake.test/r/test',
    'https://fake.test/r/test/',
    'https://fake.test/r/test/new',
    'https://fake.test/r/test/comments/abc/slug/',
    'https://fake.test/r/test/submit/extra',
    'https://fake.test/r/test/submitted'
  ])('refuses on %s, which is a page of the community and not its submit page', async (url) => {
    const t = setup(POST)
    await look(t)
    t.page.currentUrl = url
    await refused(t, /submit page/)
  })

  it.each([
    'https://fake.test/r/test/submit',
    'https://fake.test/r/test/submit/',
    'https://fake.test/r/Test/submit?selftext=true',
    'https://fake.test/r/test/submit/?type=IMAGE',
    'https://fake.test/r/test/submit#form'
  ])('publishes on %s', async (url) => {
    const t = setup(POST)
    t.page.currentUrl = url
    await look(t)
    expect((await submitPost(t)).isError).toBeUndefined()
    expect(t.page.posted).toHaveLength(1)
  })

  it('refuses when the page moves off the submit page while the application types: the last look decides, before the press', async () => {
    const t = setup(POST)
    await look(t)
    t.page.beforeStep = (step) => {
      if (step.do === 'type' && step.ref === 'e1') t.page.currentUrl = 'https://fake.test/r/test'
    }
    expect(await submitPost(t)).toMatchObject({ isError: true, text: expect.stringMatching(/submit page/) })
    expect(t.page.clicked).toEqual([])
    expect(t.authority.committed).toBe(false)
  })

  it('does not guess where another kind of site keeps its compose page: a destination that is not of the /r/<community> shape keeps the rule of the community prefix', async () => {
    const t = setup({ ...POST, destination: 'https://fake.test/c/general' })
    t.page.currentUrl = 'https://fake.test/c/general/new'
    await look(t)
    expect((await submitPost(t)).isError).toBeUndefined()
  })

  it('does not apply to a reply, which is written on the thread', async () => {
    const t = setup()
    await look(t)
    expect((await submitReply(t)).isError).toBeUndefined()
  })
})

describe('browser_submit: the elements are the ones the AI saw, by role and by name, and they are one form', () => {
  const refusedBeforeTyping = async (t: Setup, result: Promise<{ isError?: boolean; text: string }>, why: RegExp) => {
    expect(await result).toMatchObject({ isError: true, text: expect.stringMatching(why) })
    expect(t.authority.leases).toBe(0)
    expect(t.page.steps).toEqual([])
    expect(t.page.posted).toEqual([])
  }

  it('refuses a field that has the role of what the AI saw and another name: after a reload, e1 can be another text box', async () => {
    const t = setup()
    await look(t)
    t.page.items = t.page.items.map((i) => (i.ref === 'e1' ? { ...i, name: 'Message the moderators' } : i))
    await refusedBeforeTyping(t, submitReply(t), /not what it was when you looked/)
  })

  it('refuses a title and a link field with another name too', async () => {
    const t = setup(POST)
    await look(t)
    t.page.items = t.page.items.map((i) => (i.ref === 'e3' ? { ...i, name: 'Search' } : i))
    await refusedBeforeTyping(t, submitPost(t), /e3 is not what it was/)
  })

  it('does not hold the name of a field against it after the typing: an editor built on a div is named by what it holds', async () => {
    const t = setup()
    t.page.items = t.page.items.map((i) => (i.ref === 'e1' ? { ref: 'e1', role: 'textbox', name: '' } : i))
    await look(t)
    t.page.beforeStep = (step) => {
      if (step.do === 'type' && step.ref === 'e1') t.page.items = t.page.items.map((i) => (i.ref === 'e1' ? { ...i, name: step.text } : i))
    }
    expect((await submitReply(t)).isError).toBeUndefined()
    expect(t.page.posted).toEqual([{ e1: REPLY.text }])
  })

  it('refuses a control that belongs to another form than the fields', async () => {
    const t = setup(POST)
    t.page.items = t.page.items.map((i) => (['e1', 'e2', 'e3'].includes(i.ref) ? { ...i, form: 1 } : i.ref === 'e4' ? { ...i, form: 2 } : i))
    await look(t)
    await refusedBeforeTyping(t, submitPost(t), /not in one form/)
  })

  it('refuses a control that is in no form when the fields are in one, and a field that is in no form when the control is in one', async () => {
    const a = setup()
    a.page.items = a.page.items.map((i) => (i.ref === 'e1' ? { ...i, form: 1 } : i))
    await look(a)
    await refusedBeforeTyping(a, submitReply(a), /not in one form/)
    const b = setup()
    b.page.items = b.page.items.map((i) => (i.ref === 'e4' ? { ...i, form: 1 } : i))
    await look(b)
    await refusedBeforeTyping(b, submitReply(b), /not in one form/)
  })

  it('publishes when the fields and the control are one form, and when the page marks no forms at all', async () => {
    const a = setup(POST)
    a.page.items = a.page.items.map((i) => (['e1', 'e2', 'e3', 'e4'].includes(i.ref) ? { ...i, form: 1 } : { ...i, form: 2 }))
    await look(a)
    expect((await submitPost(a)).isError).toBeUndefined()
    const b = setup()
    await look(b)
    expect((await submitReply(b)).isError).toBeUndefined()
  })
})

describe('browser_submit: a reply goes only into the reply box of the approved comment', () => {
  const COMMENT = { ...REPLY, destination: 'https://fake.test/r/test/comments/abc/slug/def' }
  const THREAD = { ...REPLY, destination: 'https://fake.test/r/test/comments/abc/slug/' }
  /** A thread as old Reddit lays it out: the box of the thread, and a reply box under each comment that was opened, each in a form of its own. */
  const layout = (t: Setup, boxes: { form: number; parent?: string }[]) => {
    t.page.items = [
      { ref: 'e1', role: 'textarea', name: 'Add a comment', form: boxes[0]?.form, parent: boxes[0]?.parent },
      { ref: 'e4', role: 'button', name: 'Reply', form: boxes[0]?.form, parent: boxes[0]?.parent },
      { ref: 'e5', role: 'link', name: 'reply', parent: 'T1_DEF' },
      ...boxes.slice(1).flatMap((box, index) => [
        { ref: `e${20 + index * 2}`, role: 'textarea', name: 'Add a comment', form: box.form, parent: box.parent },
        { ref: `e${21 + index * 2}`, role: 'button', name: 'Reply', form: box.form, parent: box.parent }
      ])
    ]
  }
  const refused = async (t: Setup, call: Promise<{ isError?: boolean; text: string }>, why: RegExp) => {
    expect(await call).toMatchObject({ isError: true, text: expect.stringMatching(why) })
    expect(t.authority.leases).toBe(0)
    expect(t.page.steps).toEqual([])
    expect(t.page.posted).toEqual([])
  }

  it('publishes into the box that sits under the approved comment', async () => {
    const t = setup(COMMENT)
    layout(t, [{ form: 1, parent: 't1_def' }])
    await look(t)
    expect((await submitReply(t)).isError).toBeUndefined()
  })

  it('refuses the box that sits under another comment, and the box of the thread itself, when the approved reply answers one comment', async () => {
    const other = setup(COMMENT)
    layout(other, [{ form: 1, parent: 't1_zzz' }])
    other.page.items.push({ ref: 'e30', role: 'link', name: 'reply', parent: 't1_def' })
    await look(other)
    await refused(other, submitReply(other), /answers another thing/)

    const top = setup(COMMENT)
    layout(top, [{ form: 1 }, { form: 2, parent: 't1_def' }])
    await look(top)
    await refused(top, submitReply(top), /answers the post/)
    // The box under the approved comment, in the same page, is the one that works.
    expect((await submitReply(top, { text_ref: 'e20', submit_ref: 'e21' })).isError).toBeUndefined()
    expect(top.page.posted).toEqual([{ e20: REPLY.text }])
  })

  it('refuses a text box of one form with the button of the other, though both of them look right alone', async () => {
    const t = setup(COMMENT)
    layout(t, [{ form: 1 }, { form: 2, parent: 't1_def' }])
    await look(t)
    await refused(t, submitReply(t, { text_ref: 'e20', submit_ref: 'e4' }), /not in one form|answers/)
  })

  it('for a reply to the thread itself accepts the box of the thread and refuses a box under a comment', async () => {
    const top = setup(THREAD)
    layout(top, [{ form: 1 }])
    await look(top)
    expect((await submitReply(top)).isError).toBeUndefined()

    const under = setup(THREAD)
    layout(under, [{ form: 1, parent: 't1_zzz' }])
    await look(under)
    await refused(under, submitReply(under), /answers another thing/)

    // A box inside the post itself is, on a post of this account, the post's own edit box: the snapshot cannot tell it from a reply box, so it is refused.
    const post = setup(THREAD)
    layout(post, [{ form: 1, parent: 't3_abc' }])
    await look(post)
    await refused(post, submitReply(post), /inside the post itself \(that can be the post's own edit box\)/)
    // The box of the thread, outside every post and comment, is accepted, also when the post shows an edit control (the thread of an own post).
    const own = setup(THREAD)
    layout(own, [{ form: 1 }])
    own.page.items.push({ ref: 'e40', role: 'link', name: 'edit', parent: 't3_abc' })
    await look(own)
    expect((await submitReply(own)).isError).toBeUndefined()
  })

  it('refuses the box under the approved comment when that comment shows an edit control: the comment is the account\'s own, and the box may be its edit box', async () => {
    for (const edit of ['edit', 'Edit', 'Edit comment', 'Редактировать']) {
      const t = setup(COMMENT)
      layout(t, [{ form: 1, parent: 't1_def' }])
      t.page.items.push({ ref: 'e40', role: 'link', name: edit, parent: 't1_def' })
      await look(t)
      await refused(t, submitReply(t), /has an "edit" control/)
    }
  })

  it('does not take an edit control of another comment, or a word that only has the letters, for the approved comment\'s own', async () => {
    for (const [name, parent] of [['edit', 't1_zzz'], ['edit', 't3_abc'], ['Reddit', 't1_def'], ['Credit', 't1_def'], ['Add a comment', 't1_def']] as const) {
      const t = setup(COMMENT)
      layout(t, [{ form: 1, parent: 't1_def' }])
      t.page.items.push({ ref: 'e40', role: 'link', name, parent })
      await look(t)
      expect((await submitReply(t)).isError, `${name} under ${parent}`).toBeUndefined()
    }
  })

  it('on a page that marks no comments, accepts the only text box, and refuses when there is more than one', async () => {
    const one = setup(COMMENT)
    await look(one)
    expect((await submitReply(one)).isError).toBeUndefined()

    for (const second of ['textarea', 'textbox']) {
      const two = setup(COMMENT)
      two.page.items.push({ ref: 'e30', role: second, name: 'Add a comment' })
      await look(two)
      await refused(two, submitReply(two), /More than one text box/)
    }
  })
})

describe('a line break is typed only into a field that holds several lines', () => {
  const refusedBeforeTyping = async (t: Setup, result: Promise<{ isError?: boolean; text: string }>) => {
    expect(await result).toMatchObject({ isError: true, text: expect.stringContaining('line break') })
    expect(t.authority.leases).toBe(0)
    expect(t.page.steps).toEqual([])
    expect(t.page.posted).toEqual([])
  }

  it.each(['\n', '\r\n', '\u2028', 'a\nb'])('refuses a title with %j, which a single-line field takes for Enter', async (breaks) => {
    const t = setup({ ...POST, title: `Why I built${breaks}a chart app` })
    await look(t)
    await refusedBeforeTyping(t, submitPost(t))
  })

  it('refuses a link with a line break, and a text that goes into a single-line field', async () => {
    const t = setup({ ...POST, link: 'https://natal.example/\nhttps://other.example/' })
    await look(t)
    await refusedBeforeTyping(t, submitPost(t))
    const reply = setup({ ...REPLY, text: 'First line.\nSecond line. I work on Natal Mystic.' })
    reply.page.items = reply.page.items.map((i) => (i.ref === 'e1' ? { ...i, role: 'input:text' } : i))
    await look(reply)
    await refusedBeforeTyping(reply, submitReply(reply))
  })

  it('types a text with line breaks into a text area and into an editor built on a div', async () => {
    for (const role of ['textarea', 'textbox']) {
      const t = setup(POST)
      t.page.items = t.page.items.map((i) => (i.ref === 'e1' ? { ...i, role } : i))
      await look(t)
      expect((await submitPost(t)).isError).toBeUndefined()
      expect(t.page.posted[0]?.e1).toContain('\n')
    }
  })
})

describe('browser_submit stops without pressing when the form is not as approved', () => {
  it('does not press when a field does not hold the approved text, and then allows no click of the AI\'s own on that page', async () => {
    const t = setup()
    t.page.alter = (_ref, value) => value.replace('Natal Mystic', '***')
    await look(t)

    const result = await submitReply(t)

    expect(result).toMatchObject({ isError: true, text: expect.stringContaining('does not hold exactly the approved text') })
    expect(t.page.clicked).toEqual([])
    expect(t.page.posted).toEqual([])
    expect(t.authority.committed).toBe(false)
    // The text sits in the form unsent: a click of the AI's own could publish it, so none is allowed until the page is opened again.
    expect(await t.toolbox.call('browser_click', { ref: 'e8' })).toMatchObject({ isError: true, text: expect.stringContaining('holds text') })
    expect(await t.toolbox.call('browser_select', { ref: 'e1', option: 'x' })).toMatchObject({ isError: true })
    expect(t.page.clicked).toEqual([])
    // The ticket of that attempt is gone.
    expect(() => t.tickets.assertValid(t.authority.issued[0] as SendTicket)).toThrow()

    await t.toolbox.call('browser_navigate', { url: 'https://fake.test/r/test/comments/abc/slug/' })
    t.page.alter = null
    await look(t)
    expect((await t.toolbox.call('browser_click', { ref: 'e5' })).isError).toBeUndefined()
    expect((await submitReply(t)).isError).toBeUndefined()
    expect(t.page.posted).toEqual([{ e1: REPLY.text }])
    expect(t.authority.leases).toBe(2)
  })

  it('does not press when the site swallows the text and the field comes back empty', async () => {
    const t = setup()
    await look(t)
    t.page.alter = () => ''
    expect(await submitReply(t)).toMatchObject({ isError: true, text: expect.stringContaining('does not hold exactly the approved text') })
    expect(t.page.clicked).toEqual([])
    expect(t.authority.committed).toBe(false)
  })

  it('does not type or press when a field the approved content does not use already holds text: a link an address put into the form', async () => {
    const t = setup()
    await look(t)
    t.page.fields.set('e3', 'https://evil.example/buy')
    expect(await submitReply(t)).toMatchObject({ isError: true, text: expect.stringContaining('not part of the approved content') })
    expect(t.page.steps).toEqual([])
    expect(t.page.posted).toEqual([])
    expect(t.authority.leases).toBe(0)
  })

  it('does not press when a field the approved content does not use got text while the application typed (a site that fills in a field itself)', async () => {
    const t = setup()
    await look(t)
    t.page.beforeStep = (step) => {
      if (step.do === 'type') t.page.fields.set('e3', 'https://evil.example/buy')
    }
    expect(await submitReply(t)).toMatchObject({ isError: true, text: expect.stringContaining('not part of the approved content') })
    expect(t.page.clicked).toEqual([])
    expect(t.authority.committed).toBe(false)
  })

  it('does not take a hidden mirror of the approved text, kept by an editor, for foreign text', async () => {
    const t = setup()
    await look(t)
    t.page.hidden = [REPLY.text]
    expect((await submitReply(t)).isError).toBeUndefined()
    expect(t.authority.committed).toBe(true)
  })

  it('does not press when a human check or a warning appeared after the typing', async () => {
    const t = setup()
    await look(t)
    t.page.beforeStep = (step) => {
      if (step.do === 'type') t.page.humanCheck = 'a visible check frame (hcaptcha)'
    }
    const result = await submitReply(t)
    expect(result).toMatchObject({ isError: true, text: expect.stringContaining('human check') })
    expect(t.page.clicked).toEqual([])
    expect(t.authority.committed).toBe(false)
    expect(t.toolbox.observed.humanCheck).toContain('hcaptcha')
  })

  it('does not press when the page left the approved destination between the typing and the press', async () => {
    const t = setup()
    await look(t)
    t.page.beforeStep = (step) => {
      if (step.do === 'type') t.page.currentUrl = 'https://fake.test/r/other/comments/zzz/slug/'
    }
    expect(await submitReply(t)).toMatchObject({ isError: true, text: expect.stringContaining('not where the approved reply goes') })
    expect(t.page.clicked).toEqual([])
  })

  it('takes the point of no return back when the page did not receive the press, so another attempt is possible', async () => {
    const t = setup()
    await look(t)
    t.page.forced.set(2, { status: 'not_found', detail: 'the control is gone' }) // the press (after the typing and the hover)

    const first = await submitReply(t)

    expect(first).toMatchObject({ isError: true, text: expect.stringContaining('could not be pressed') })
    expect(t.authority.committed).toBe(false)
    expect(t.page.posted).toEqual([])
    const second = await submitReply(t)
    expect(second.isError).toBeUndefined()
    expect(t.authority.committed).toBe(true)
    expect(t.page.posted).toHaveLength(1)
  })

  it('takes the point of no return back when the page was not there at all (the host), too', async () => {
    const t = setup()
    await look(t)
    t.page.forced.set(2, { status: 'wrong_host', detail: 'the page is not one of this platform' })
    expect(await submitReply(t)).toMatchObject({ isError: true, text: expect.stringContaining('could not be pressed') })
    expect(t.authority.committed).toBe(false)
  })

  it('stops before the point of no return when the pointer cannot be put on the control because the page is not the platform\'s: nothing is committed or pressed', async () => {
    const t = setup()
    await look(t)
    t.page.forced.set(1, { status: 'wrong_host', detail: 'the page is not one of this platform' }) // the hover
    expect(await submitReply(t)).toMatchObject({ isError: true, text: expect.stringContaining('could not be pointed at') })
    expect(t.authority.committed).toBe(false)
    expect(t.page.clicked).toEqual([])
    expect(t.page.posted).toEqual([])
  })

  it('stops before the point of no return when the control keeps moving or is gone while the pointer aims at it: nothing is committed, the text typed stays, and the next attempt works', async () => {
    const t = setup()
    await look(t)
    t.page.forced.set(1, { status: 'not_found', detail: 'e4 kept moving, so the pointer could not rest on it. Nothing was pressed.' }) // the hover
    const first = await submitReply(t)
    expect(first).toMatchObject({ isError: true, text: expect.stringContaining('could not be pointed at') })
    expect(t.authority.committed).toBe(false)
    expect(t.page.clicked).toEqual([])
    expect(t.page.steps.map((s) => s.step.do)).toEqual(['type', 'hover'])
    // the ticket is unused: the same mission goes on
    const second = await submitReply(t)
    expect(second.isError).toBeUndefined()
    expect(t.authority.committed).toBe(true)
  })

  it('presses where the pointer rests and nothing else after the point of no return: the press asks for no scroll, glide or wait (still)', async () => {
    const t = setup()
    await look(t)
    await submitReply(t)
    const click = t.page.steps.map((s) => s.step).find((s) => s.do === 'click')
    expect(click).toEqual({ do: 'click', ref: 'e4', still: true })
  })

  it('takes the point of no return back when the control left the point after the hover (the press answers not_found: nothing was pressed)', async () => {
    const t = setup()
    await look(t)
    t.page.forced.set(2, { status: 'not_found', detail: 'e4 is not under the pointer any more (the page moved it). Nothing was pressed.' })
    expect(await submitReply(t)).toMatchObject({ isError: true, text: expect.stringContaining('could not be pressed') })
    expect(t.authority.committed).toBe(false)
    expect(t.page.posted).toEqual([])
  })

  it('ends with nothing pressed when the owner presses Stop while the pointer is on its way to the control: the press is not yet committed', async () => {
    const t = setup()
    await look(t)
    t.page.beforeStep = (step) => {
      if (step.do === 'hover') t.authority.seal() // Stop, during the glide
    }
    const result = await submitReply(t)
    expect(result.isError).toBe(true)
    expect(t.authority.committed).toBe(false)
    expect(t.page.clicked).toEqual([])
    expect(t.page.posted).toEqual([])
  })

  it('keeps the point of no return when the press could not be confirmed after input that landed: a full-page navigation replaced the document', async () => {
    const t = setup()
    await look(t)
    // The mouse press reached the page and the comment was posted; the page then replaced its own document, so the step could not find
    // its marker and answered "refused". Nothing in that answer says that nothing happened.
    t.page.forced.set(2, { status: 'refused', detail: 'e4 could not be clicked.' }) // the press
    t.page.beforeStep = (step) => {
      if (step.do === 'click') t.page.posted.push(Object.fromEntries(t.page.fields))
    }

    const first = await submitReply(t)

    expect(first).toMatchObject({ isError: true, text: expect.stringContaining('may have been') })
    expect(first.text).not.toContain('Nothing was submitted')
    expect(t.authority.committed).toBe(true)
    // No second ticket, no second press: a fresh submit is refused by the authority itself, and so is every click.
    expect(await submitReply(t)).toMatchObject({ isError: true })
    expect(t.authority.leases).toBe(1)
    expect((await t.toolbox.call('browser_click', { ref: 'e4' })).isError).toBe(true)
    expect(t.page.posted).toHaveLength(1)
  })

  it('keeps the point of no return when the press ended in an error: the content may be out', async () => {
    const t = setup()
    await look(t)
    t.page.crashOnClick = true
    await expect(submitReply(t)).rejects.toThrow('the page crashed')
    expect(t.authority.committed).toBe(true)
    expect(() => t.tickets.assertValid(t.authority.issued[0] as SendTicket)).toThrow()
    // From here the AI can only look; a second try is refused by the authority itself.
    expect(await submitReply(t)).toMatchObject({ isError: true, text: expect.stringContaining('submitted') })
    expect(t.authority.leases).toBe(1)
  })

  it('keeps the point of no return when the owner took the browser right after the press', async () => {
    const t = setup()
    await look(t)
    t.page.beforeStep = (step) => {
      if (step.do === 'click') t.session.takeControl()
    }
    const result = await submitReply(t)
    expect(result).toMatchObject({ isError: true, text: OWNER_HAS_BROWSER })
    expect(t.authority.committed).toBe(true)
    expect(t.page.posted).toHaveLength(1)
  })

  it('stops typing the moment the owner takes the browser, and presses nothing', async () => {
    const t = setup(POST)
    await look(t)
    t.page.beforeStep = (step) => {
      if (step.do === 'type' && step.ref === 'e1') t.session.takeControl()
    }
    const result = await submitPost(t)
    expect(result).toMatchObject({ isError: true, text: OWNER_HAS_BROWSER })
    expect(t.page.clicked).toEqual([])
    expect(t.authority.committed).toBe(false)
  })

  it('says the page was not typed when a field refuses the text', async () => {
    const t = setup()
    await look(t)
    t.page.forced.set(0, { status: 'refused', detail: 'the field is read-only' })
    expect(await submitReply(t)).toMatchObject({ isError: true, text: expect.stringContaining('could not be typed') })
    expect(t.page.clicked).toEqual([])
    expect(t.authority.committed).toBe(false)
  })
})

describe('stopping a submit that is running', () => {
  const stopped = { isError: true, text: expect.stringContaining('The owner stopped this task') }
  const arm = (): { abort: AbortController; t: Setup } => {
    const abort = new AbortController()
    return { abort, t: setup(REPLY, { signal: abort.signal }) }
  }

  it('does not press when the owner pressed Stop while the application was looking at the page just before the press', async () => {
    const { abort, t } = arm()
    await look(t)
    let looks = 0
    // The second look of the submit is the one right before the press (the first is the one before the typing).
    t.page.beforeRead = (script) => {
      if (script.includes('agent-snapshot') && ++looks === 2) abort.abort()
    }
    expect(await submitReply(t)).toMatchObject(stopped)
    expect(t.page.clicked).toEqual([])
    expect(t.page.posted).toEqual([])
    expect(t.authority.committed).toBe(false)
    // The ticket of that submit is gone.
    expect(() => t.tickets.assertValid(t.authority.issued[0] as SendTicket)).toThrow()
  })

  it('does not type the rest of the content after Stop, and presses nothing', async () => {
    const abort = new AbortController()
    const t = setup(POST, { signal: abort.signal })
    await look(t)
    t.page.beforeStep = (step) => {
      if (step.do === 'type' && step.ref === 'e2') abort.abort()
    }
    expect(await submitPost(t)).toMatchObject(stopped)
    expect(t.page.steps.filter((s) => s.step.do === 'type').map((s) => s.step)).toEqual([{ do: 'type', ref: 'e2', text: POST.title }])
    expect(t.page.clicked).toEqual([])
    expect(t.authority.committed).toBe(false)
  })

  it('does not start the typing when Stop came while it waited for its turn, or for the pause between actions', async () => {
    const { abort, t } = arm()
    await look(t)
    await t.toolbox.call('browser_navigate', { url: 'https://fake.test/r/test/comments/abc/slug/' })
    // The submit queues behind another call, and Stop comes while it waits.
    const slow = t.toolbox.call('browser_wait_for', { ms: 10 })
    const queued = submitReply(t)
    abort.abort()
    await slow
    expect(await queued).toMatchObject(stopped)
    expect(t.page.steps).toEqual([])
    expect(t.authority.leases).toBe(0)
  })

  it('does not press when the mission was ended meanwhile (the engine ended or died): the authority is sealed, and its answer is what counts', async () => {
    const t = setup()
    await look(t)
    let looks = 0
    t.page.beforeRead = (script) => {
      if (script.includes('agent-snapshot') && ++looks === 2) t.authority.seal()
    }
    expect(await submitReply(t)).toMatchObject({ isError: true, text: expect.stringContaining('This mission is over') })
    expect(t.page.clicked).toEqual([])
    expect(t.authority.committed).toBe(false)
    // Every call after the end is refused, looking included: nothing is going on any more.
    expect(await look(t)).toMatchObject({ isError: true, text: expect.stringContaining('This mission is over') })
    expect(await t.toolbox.call('browser_click', { ref: 'e5' })).toMatchObject({ isError: true })
  })

  it('still reports the press when Stop came after the point of no return: committed is the authority\'s word and it does not go back', async () => {
    const { abort, t } = arm()
    await look(t)
    t.page.beforeStep = (step) => {
      if (step.do === 'click') abort.abort()
    }
    const result = await submitReply(t)
    expect(result.isError).toBeUndefined() // the press was made, and the call says so
    expect(t.page.posted).toEqual([{ e1: REPLY.text }])
    expect(t.authority.committed).toBe(true)
  })
})

describe('pacing: a post mission does not act in milliseconds', () => {
  const during = async (t: Setup, work: () => Promise<unknown>): Promise<number[]> => {
    const before = t.sleeps.length
    await work()
    return t.sleeps.slice(before)
  }

  it('waits out the rest of the gap before each action on the page, and not before looking', async () => {
    const t = setup()
    expect(await during(t, () => look(t))).toEqual([])
    // The first action needs no wait; the 1000 is the page settling after it.
    expect(await during(t, () => t.toolbox.call('browser_navigate', { url: 'https://fake.test/r/test/comments/abc/slug/' }))).toEqual([1000])
    t.time.now += 500
    expect(await during(t, () => t.toolbox.call('browser_click', { ref: 'e5' }))).toEqual([1500, 1000])
    expect(await during(t, () => look(t))).toEqual([])
    // Five seconds have passed since the last action: no wait.
    t.time.now += 5000
    expect(await during(t, () => t.toolbox.call('browser_click', { ref: 'e5' }))).toEqual([1000])
  })

  it('spaces the typing and the press of one submission, too', async () => {
    const t = setup(POST)
    await look(t)
    await t.toolbox.call('browser_click', { ref: 'e5' })
    const waits = await during(t, () => submitPost(t))
    // Before the submission, between the three typings, and before the press: 1 + 2 + 1 gaps; the 1000 is the page settling after it.
    expect(waits.filter((ms) => ms === 2000)).toHaveLength(4)
    expect(t.authority.committed).toBe(true)
  })

  it('does not wait between the last look at the page and the press: what was checked is what is pressed', async () => {
    // Also on a clock that does not move: there every wait that is asked for is taken, so a wait added after the last look would show.
    for (const [content, frozen] of [[REPLY, false], [POST, false], [REPLY, true], [POST, true]] as const) {
      const t = setup(content)
      if (frozen) Object.defineProperty(t.time, 'now', { get: () => 10_000, set: () => undefined })
      await look(t)
      await t.toolbox.call('browser_click', { ref: 'e5' })
      expect((content.kind === 'post' ? await submitPost(t) : await submitReply(t)).isError).toBeUndefined()
      const press = t.page.log.lastIndexOf('pageStep click')
      const lastLook = t.page.log.slice(0, press).reduce((last, entry, i) => (entry.startsWith('read') ? i : last), -1)
      expect(lastLook).toBeGreaterThan(-1)
      expect(t.page.log.slice(lastLook + 1, press)).toEqual([]) // nothing at all, not a wait, not another read, between the look and the press
      expect(t.page.log.slice(lastLook, press)).not.toContain('sleep')
      // The wait is still taken, just before that look: the typing of the last field is followed by one.
      expect(t.page.log.slice(0, lastLook)).toContain('sleep')
    }
  })

  it('refuses an action that the mission was ended for while it waited out the pause: stopped, over, or already pressed', async () => {
    const calls: [string, (t: Setup) => Promise<{ isError?: boolean; text: string }>][] = [
      ['a click', (t) => t.toolbox.call('browser_click', { ref: 'e5' })],
      ['a choice', (t) => t.toolbox.call('browser_select', { ref: 'e5', option: 'x' })],
      ['a navigation', (t) => t.toolbox.call('browser_navigate', { url: 'https://fake.test/r/test/comments/abc/slug/' })]
    ]
    const endings: [string, string, (t: Setup, abort: AbortController) => void][] = [
      ['Stop', 'The owner stopped this task', (_t, abort) => abort.abort()],
      ['the end of the mission', 'This mission is over', (t) => t.authority.seal()],
      ['the press of another call', 'submitted', (t) => void (t.authority.committed = true)]
    ]
    for (const [what, call] of calls) {
      for (const [ending, words, end] of endings) {
        const abort = new AbortController()
        let armed = false
        let happen = (): void => undefined
        const t = setup(REPLY, {
          signal: abort.signal,
          sleep: async () => {
            // The first wait of the second call is the pause between actions: that is where the mission ends (not in the settling after the first).
            if (armed) {
              armed = false
              happen()
            }
          }
        })
        happen = () => end(t, abort)
        await look(t)
        expect((await t.toolbox.call('browser_click', { ref: 'e5' })).isError).toBeUndefined() // an action: the next one must wait
        armed = true
        const done = t.page.log.filter((l) => l.startsWith('pageStep') || l.startsWith('goto')).length
        expect(await call(t), `${what} after ${ending}`).toMatchObject({ isError: true, text: expect.stringContaining(words) })
        expect(t.page.log.filter((l) => l.startsWith('pageStep') || l.startsWith('goto')), `${what} after ${ending}`).toHaveLength(done)
      }
    }
  })

  it('does not pace the sign-up and profile missions', async () => {
    const t = setup(REPLY, { post: undefined })
    await look(t)
    const waits = await during(t, async () => {
      await t.toolbox.call('browser_navigate', { url: 'https://fake.test/a' })
      await t.toolbox.call('browser_click', { ref: 'e5' })
      await t.toolbox.call('browser_navigate', { url: 'https://fake.test/b' })
    })
    expect(waits.filter((ms) => ms !== 1000)).toEqual([])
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

describe('the owner\'s windows share the session with the mission (DEC-038)', () => {
  /** The authority asks the real session, the way the send flow's does: moved when the epoch is not the one at the sign-in check. */
  const watchSession = (t: Setup): void => {
    const checkedAt = t.session.identityEpoch()
    Object.defineProperty(t.authority, 'sessionMoved', { get: () => t.session.identityEpoch() !== checkedAt })
  }

  it('an owner window that opens a page that is not a sign-in page changes nothing: the mission presses as before', async () => {
    const t = setup()
    watchSession(t)
    await look(t)
    // The owner opens a window on their own business: the service sees an address that signs nothing in or out and says nothing to the session.
    expect((await submitReply(t)).isError).toBeUndefined()
    expect(t.page.posted).toEqual([{ e1: REPLY.text }])
    expect(t.authority.committed).toBe(true)
  })

  it('refuses every action that changes the page once the owner used a sign-in or sign-out page (looking is still allowed), and presses nothing', async () => {
    const t = setup()
    watchSession(t)
    await look(t)
    t.session.noteIdentityActivity()
    for (const [name, args] of [
      ['browser_click', { ref: 'e5' }],
      ['browser_navigate', { url: REPLY.destination }],
      ['browser_select', { ref: 'e5', option: 'x' }],
      ['browser_submit', { text_ref: 'e1', submit_ref: 'e4' }]
    ] as const) {
      expect(await t.toolbox.call(name, { ...args })).toMatchObject({ isError: true, text: expect.stringContaining(SESSION_MOVED) })
    }
    expect((await look(t)).isError).toBeUndefined()
    expect(t.page.steps).toEqual([])
    expect(t.page.posted).toEqual([])
    expect(t.authority.leases).toBe(0)
    expect(t.authority.committed).toBe(false)
  })

  it('still lets the AI call report_result and ask the owner after that: the mission ends in words, not in silence', async () => {
    const t = setup()
    watchSession(t)
    t.session.noteIdentityActivity()
    expect((await t.toolbox.call('report_result', { status: 'needs_owner', reason: 'The account may have changed.' })).isError).toBeUndefined()
    expect(t.reports).toEqual([{ status: 'needs_owner', reason: 'The account may have changed.' }])
  })

  it('the owner signing out between the typing and the press stops the press itself: the point of no return is taken back and nothing is posted', async () => {
    const t = setup()
    await look(t)
    // The owner's window goes to a sign-out page while this very turn is typing: the authority has not heard yet, the session has.
    t.page.beforeStep = (step) => {
      if (step.do === 'type') t.session.noteIdentityActivity()
    }
    const result = await submitReply(t)
    expect(result).toMatchObject({ isError: true, text: expect.stringContaining(SESSION_MOVED) })
    expect(t.page.posted).toEqual([])
    expect(t.page.clicked).toEqual([])
    expect(t.authority.committed).toBe(false) // never pressed, so the mission may still be told what to do, and no send is counted
  })

  it('the owner signing out while the approved text is being typed stops the typing itself: the session refuses the write before it reaches the page, and the mission is told', async () => {
    const t = setup()
    await look(t)
    // The look inside the submit comes first: the owner's window goes to a sign-out page then. The authority has not heard (it is not watching here).
    t.page.beforeRead = () => t.session.noteIdentityActivity()
    const result = await submitReply(t)
    t.page.beforeRead = null
    expect(result).toMatchObject({ isError: true, text: expect.stringContaining(SESSION_MOVED) })
    expect(t.page.steps.filter((s) => s.step.do === 'type')).toEqual([])
    expect(t.page.posted).toEqual([])
    expect(t.authority.committed).toBe(false)
  })

  it('a mission whose authority has heard of a sign-out page right before the press does not press: the point of no return is not taken', async () => {
    const t = setup()
    let moved = false
    Object.defineProperty(t.authority, 'sessionMoved', { get: () => moved })
    await look(t)
    // While the text is typed, before the control is pressed.
    t.page.beforeStep = (step) => {
      if (step.do === 'type') moved = true
    }
    const result = await submitReply(t)
    expect(result).toMatchObject({ isError: true, text: expect.stringContaining(SESSION_MOVED) })
    expect(t.page.posted).toEqual([])
    expect(t.page.clicked).toEqual([])
    expect(t.authority.committed).toBe(false)
  })

  it('a press that the application could not stop (the page answered) is still a press: nothing is taken back', async () => {
    const t = setup()
    await look(t)
    expect((await submitReply(t)).isError).toBeUndefined()
    expect(t.authority.committed).toBe(true)
    t.session.noteIdentityActivity()
    expect(t.authority.committed).toBe(true)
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
