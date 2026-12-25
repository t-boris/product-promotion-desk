// The set-up the tests of the tools of a post mission share: a page with a compose form, the approved contents and a toolbox over them.
// Not imported by production code.

import { ControlledSession } from '../browser-session'
import type { PageStep, PageStepResult } from '../ports'
import { FakeClock, FakePage } from '../testing/fakes'
import { TicketAuthority } from '../tickets'
import { TestAuthority } from './post-test-helpers'
import type { ApprovedContent } from './post-submit'
import { BrowserToolbox, type ToolboxDeps } from './toolbox'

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
    if (script.includes('ppd-form-text')) return this.formText() as T
    if (script.includes('agent-snapshot')) return this.snapshot() as T
    const field = /ppd-field (e\d+)/.exec(script)
    if (field) return (this.fields.get(field[1] as string) ?? null) as T
    return undefined as T
  }

  /** What the script that reads the fields answers: every text the form holds, blanks left out. */
  private formText(): unknown {
    if (this.readThrows) throw new Error('the script failed')
    if (this.fieldsUnreadable) return 'not an answer'
    const blank = (text: string): boolean => text.replace(/[\s\u200b-\u200d\u2060\ufeff]/g, '') === ''
    const typed = [...this.fields].filter(([, text]) => !blank(text)).map(([ref, text]) => ({ ref, text }))
    return [...typed, ...this.hidden.map((text) => ({ ref: null, text }))]
  }

  private snapshot(): unknown {
    return {
      url: this.currentUrl,
      title: 'Thread',
      text: 'A thread',
      alerts: this.alerts,
      humanCheck: this.humanCheck,
      ...(this.scroll ? { scroll: this.scroll } : {}),
      elements: this.items.map((item) => this.shown(item))
    }
  }

  /** An element as the snapshot lists it, with the start of what it holds. */
  private shown(item: Item): Item {
    const held = this.fields.get(item.ref)?.slice(0, 60)
    if (held === undefined) return { ...item }
    return { ...item, value: held, ...(this.nameFieldsByContent && item.ref === 'e1' ? { name: held } : {}) }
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
    if (step.do === 'click') return this.press(item)
    return { status: 'done', detail: 'ok' }
  }

  private press(item: Item): PageStepResult {
    if (this.crashOnClick) throw new Error('the page crashed')
    if (item.disabled) return { status: 'refused', detail: 'disabled' }
    this.clicked.push(item.ref)
    if (['e4', 'e8', 'e21'].includes(item.ref)) {
      this.posted.push(Object.fromEntries(this.fields))
      // A site empties its form once the comment is posted.
      this.fields.clear()
    }
    return { status: 'done', detail: 'clicked' }
  }
}

export const REPLY: ApprovedContent = { kind: 'reply', title: null, text: 'Glad it helps. I work on Natal Mystic, so I am biased.', link: null, destination: 'https://fake.test/r/test/comments/abc/slug/def' }
export const POST: ApprovedContent = { kind: 'post', title: 'Why I built a chart app', text: 'It started with a spreadsheet.\nDisclosure: I am the developer.', link: 'https://natal.example/', destination: 'https://fake.test/r/test' }

export function setup(content: ApprovedContent = REPLY, over: Partial<ToolboxDeps> = {}) {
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

export type Setup = ReturnType<typeof setup>
export const look = (t: Setup) => t.toolbox.call('browser_snapshot', {})
export const submitReply = (t: Setup, extra: Record<string, unknown> = {}) => t.toolbox.call('browser_submit', { text_ref: 'e1', submit_ref: 'e4', ...extra })
export const submitPost = (t: Setup, extra: Record<string, unknown> = {}) => t.toolbox.call('browser_submit', { title_ref: 'e2', text_ref: 'e1', link_ref: 'e3', submit_ref: 'e4', ...extra })
