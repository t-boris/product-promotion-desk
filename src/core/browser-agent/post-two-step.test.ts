// A form whose text field and control that publishes are on different steps (Facebook's composer with a picture: the text and the picture, then
// Next, then Post), published by browser_submit in two calls: the fields and next_ref, then submit_ref only. What the toolbox holds to: the text is
// typed once, Next is never a control that publishes, the second call types nothing and presses under a ticket, and while the typed content is in
// the form the AI's own clicks are Next and Continue alone. A composer an earlier attempt left open is closed with Close or Discard, and nothing else
// is pressed while it holds text.

import { createHash } from 'node:crypto'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { ControlledSession } from '../browser-session'
import type { PageStep, PageStepResult } from '../ports'
import { FakeClock, FakePage } from '../testing/fakes'
import { TicketAuthority } from '../tickets'
import { TestAuthority } from './post-test-helpers'
import { DECLINE_OFFER_RULE, closesForm, nextControlProblem, type ApprovedContent, type ApprovedFile } from './post-submit'
import { BrowserToolbox } from './toolbox'

interface Item {
  ref: string
  role: string
  name: string
  submits?: boolean
  disabled?: boolean
}

/**
 * A composer of a site that takes pictures, in one of three shapes. "facebook": the text field and the file input on the first step, Next, then
 * Post on the second (which shows no field). "instagram": the file input and Next, then the caption and Share. "one-step": the text field and Post
 * together. Close asks "Discard post?" while the composer holds anything; Discard empties and closes it.
 */
class ComposerPage extends FakePage {
  step: 1 | 2 = 1
  open = true
  confirming = false
  /** What the fields hold, by the name of the field (not by ref: a step numbers its elements anew). */
  text = ''
  pictures = 0
  /** How many times something was typed into the text field. */
  typings = 0
  document = 1
  /** The second step shows the text in a field of its own (a preview the site keeps): "ours" holds what was typed, "other" holds something else. */
  preview: 'none' | 'ours' | 'other' = 'none'
  /** The first step's Next is a submit button of the form. */
  nextSubmits = false
  /**
   * Offers laid over the page after Post, one after another (live on Facebook, 2026-12-04: "Add button" and "Not now"): the post is held, with the
   * composer behind the offer, until the first one is answered.
   */
  offers = 0
  /** The offer shown now (1 for the first), or 0 when none is. */
  private offer = 0
  private held: { text: string; pictures: number } | null = null
  /** A banner of the page from the start, with a "Not now" of its own (a site's "Turn on notifications?"). */
  notice = false
  readonly clicked: string[] = []
  readonly published: { text: string; pictures: number }[] = []

  constructor(readonly shape: 'facebook' | 'instagram' | 'one-step') {
    super()
  }

  items(): Item[] {
    const at = 3 * this.offer + 3
    const offer = this.offer > 0 ? [{ ref: `e${at}`, role: 'button', name: 'Add button' }, { ref: `e${at + 1}`, role: 'button', name: 'Not now' }, { ref: `e${at + 2}`, role: 'button', name: 'Boost post' }] : []
    return [...this.composer(), ...offer, ...(this.notice ? [{ ref: 'e20', role: 'button', name: 'Not now' }] : [])]
  }

  private composer(): Item[] {
    if (!this.open) return [{ ref: 'e1', role: 'button', name: "What's on your mind?" }]
    // "Discard post?" lies over the composer, whose text field is still there behind it.
    if (this.confirming) return [{ ref: 'e1', role: 'button', name: 'Discard' }, { ref: 'e2', role: 'button', name: 'Continue editing' }, { ref: 'e3', role: 'textbox', name: "What's on your mind, VIVAA?" }]
    if (this.shape === 'facebook' && this.step === 1) {
      return [
        { ref: 'e1', role: 'input:file', name: 'Photo/video' },
        { ref: 'e2', role: 'textbox', name: "What's on your mind, VIVAA?" },
        { ref: 'e3', role: 'button', name: 'Next', ...(this.nextSubmits ? { submits: true } : {}) },
        { ref: 'e4', role: 'button', name: 'Close' }
      ]
    }
    if (this.shape === 'facebook') {
      return [
        { ref: 'e1', role: 'button', name: 'Back' },
        { ref: 'e2', role: 'button', name: 'Post' },
        { ref: 'e3', role: 'button', name: 'Close' },
        { ref: 'e4', role: 'combobox', name: 'Audience' },
        ...(this.preview === 'none' ? [] : [{ ref: 'e5', role: 'textbox', name: 'Preview' }])
      ]
    }
    if (this.shape === 'instagram' && this.step === 1) return [{ ref: 'e1', role: 'input:file', name: 'Select from computer' }, { ref: 'e2', role: 'button', name: 'Next' }]
    if (this.shape === 'instagram') return [{ ref: 'e1', role: 'textarea', name: 'Write a caption...' }, { ref: 'e2', role: 'button', name: 'Share' }]
    return [
      { ref: 'e1', role: 'input:file', name: 'Photo/video' },
      { ref: 'e2', role: 'textbox', name: "What's on your mind, VIVAA?" },
      { ref: 'e3', role: 'button', name: 'Post' },
      { ref: 'e4', role: 'button', name: 'Close' }
    ]
  }

  /** The ref of the text field on the step shown now, or null when it shows none. */
  private textField(): string | null {
    if (!this.open) return null
    if (this.confirming) return 'e3'
    if (this.shape === 'instagram') return this.step === 2 ? 'e1' : null
    if (this.shape === 'facebook' && this.step === 2) return this.preview === 'none' ? null : 'e5'
    return 'e2'
  }

  private shownText(): string {
    if (this.shape === 'facebook' && this.step === 2) return this.preview === 'other' ? 'Something the site wrote.' : this.text
    return this.text
  }

  override async goto(url: string): Promise<void> {
    await super.goto(url)
    this.document += 1
    Object.assign(this, { step: 1, open: true, confirming: false, text: '', pictures: 0 })
  }

  override async read<T>(script: string): Promise<T> {
    if (script.includes('ppd-document')) return String(this.document) as T
    const field = this.textField()
    if (script.includes('ppd-form-text')) return (field && this.shownText().trim() !== '' ? [{ ref: field, text: this.shownText() }] : []) as T
    if (script.includes('agent-snapshot')) {
      const text = `Create post${this.pictures > 0 ? ` (${this.pictures} photo shown)` : ''}`
      return { url: this.currentUrl, title: 'Facebook', text, alerts: [], humanCheck: '', elements: this.items() } as T
    }
    const asked = /ppd-field (e\d+)/.exec(script)
    if (asked) return (asked[1] === field ? this.shownText() : null) as T
    if (/ppd-files (e\d+)/.test(script)) return [] as T
    return undefined as T
  }

  override async pageStep(step: PageStep): Promise<PageStepResult> {
    this.steps.push({ step, hosts: [] })
    if (!('ref' in step)) return { status: 'done', detail: 'ok' }
    const item = this.items().find((i) => i.ref === step.ref)
    if (!item) return { status: 'not_found', detail: 'no such element' }
    if (step.do === 'upload') {
      this.pictures += 1 + (step.also?.length ?? 0)
      return { status: 'done', detail: 'uploaded' }
    }
    if (step.do === 'type') {
      this.typings += 1
      this.text = step.text
      return { status: 'done', detail: 'typed' }
    }
    if (step.do !== 'click') return { status: 'done', detail: 'ok' }
    this.clicked.push(item.name)
    if (item.name === "What's on your mind?") this.open = true
    else if (item.name === 'Close') {
      if (this.text || this.pictures) this.confirming = true
      else this.open = false
    } else if (item.name === 'Discard') Object.assign(this, { confirming: false, open: false, step: 1, text: '', pictures: 0 })
    else if (item.name === 'Continue editing') this.confirming = false
    else if (item.name === 'Next') this.step = 2
    else if (item.name === 'Post' && this.offers > 0 && this.offer === 0) Object.assign(this, { held: { text: this.text, pictures: this.pictures }, offer: 1 })
    else if (item.name === 'Post' || item.name === 'Share') {
      this.published.push({ text: this.text, pictures: this.pictures })
      Object.assign(this, { open: false, step: 1, text: '', pictures: 0 })
    } else if (item.name === 'Not now' && item.ref !== 'e20') {
      if (this.held) this.published.push(this.held)
      this.held = null
      this.offer = this.offer < this.offers ? this.offer + 1 : 0
      if (this.offer === 0) Object.assign(this, { open: false, step: 1, text: '', pictures: 0 })
    }
    return { status: 'done', detail: 'ok' }
  }
}

let dir: string | undefined
afterEach(() => {
  if (dir) rmSync(dir, { recursive: true, force: true })
  dir = undefined
})

function approvedFile(name: string): ApprovedFile {
  const folder = (dir ??= mkdtempSync(join(tmpdir(), 'ppd-two-step-')))
  const path = join(folder, name)
  writeFileSync(path, name)
  return { name, path, sha256: createHash('sha256').update(name).digest('hex') }
}

const PAGE = 'https://www.facebook.com/brandpage'
const CAPTION = 'A caption for the picture.'

function setup(shape: ComposerPage['shape'] = 'facebook', over: Partial<ApprovedContent> = {}) {
  const clock = new FakeClock()
  const tickets = new TicketAuthority(clock)
  const page = new ComposerPage(shape)
  const instagram = shape === 'instagram'
  page.currentUrl = instagram ? 'https://www.instagram.com/brand/' : PAGE
  const approved: ApprovedContent = { kind: 'post', title: null, text: CAPTION, link: null, destination: page.currentUrl, attachments: [approvedFile('photo.png')], ...over }
  const session = new ControlledSession('acc', async () => page, tickets)
  const authority = new TestAuthority(tickets, approved)
  const said: string[] = []
  const toolbox = new BrowserToolbox({
    withPage: (work) => session.withAgentControl('post', work),
    hosts: [instagram ? 'instagram.com' : 'facebook.com'],
    values: {},
    sleep: async () => undefined,
    say: (line) => void said.push(line),
    ask: async () => 'done',
    note: () => undefined,
    report: () => undefined,
    askWaitMs: 20,
    post: { authority, minGapMs: 0 }
  })
  const call = (name: string, args: Record<string, unknown> = {}) => toolbox.call(name, args)
  return { page, authority, toolbox, call, said }
}
type Setup = ReturnType<typeof setup>

/** The first step of Facebook's composer done as the brief says: look, put the picture in, and the fields with next_ref. */
async function typedBeforeNext(t: Setup): Promise<void> {
  await t.call('browser_snapshot')
  expect((await t.call('browser_attach', { ref: 'e1' })).isError).toBeUndefined()
  await t.call('browser_snapshot')
  const first = await t.call('browser_submit', { text_ref: 'e2', next_ref: 'e3' })
  expect(first.isError).toBeUndefined()
  expect(first.text).toContain('Nothing is published yet')
  await t.call('browser_snapshot')
}

describe('a form whose text and control that publishes are on different steps (Facebook\'s composer with a picture)', () => {
  it('is published once in two calls: typed and read back before Next, then Post pressed under a ticket, with the text typed once', async () => {
    const t = setup()
    await typedBeforeNext(t)
    expect(t.page.step).toBe(2)
    expect(t.page.published).toEqual([])
    // Next published nothing, so no point of no return was taken: the second call gets a ticket of its own.
    expect(t.authority.committed).toBe(false)

    const second = await t.call('browser_submit', { submit_ref: 'e2' })

    expect(second.isError).toBeUndefined()
    expect(t.page.published).toEqual([{ text: CAPTION, pictures: 1 }])
    expect(t.page.typings).toBe(1)
    expect(t.page.clicked).toEqual(['Next', 'Post'])
    expect(t.authority.leases).toBe(2)
    expect(t.authority.committed).toBe(true)
    expect(t.said).toEqual(expect.arrayContaining(['Typed the approved text into "What\'s on your mind, VIVAA?"', 'Pressed "Next"', 'Pressed "Post"']))
  })

  it('compares a text the next step shows with the approved one: the same is accepted, another refuses the press', async () => {
    const same = setup()
    same.page.preview = 'ours'
    await typedBeforeNext(same)
    expect((await same.call('browser_submit', { submit_ref: 'e2' })).isError).toBeUndefined()
    expect(same.page.published).toHaveLength(1)

    const other = setup()
    other.page.preview = 'other'
    await typedBeforeNext(other)
    expect(await other.call('browser_submit', { submit_ref: 'e2' })).toMatchObject({ isError: true, text: expect.stringContaining('not part of the approved content') })
    expect(other.page.published).toEqual([])
    expect(other.authority.committed).toBe(false)
  })

  it('never types twice: a second call that names a field, or next_ref again, is refused without a ticket', async () => {
    const t = setup()
    await typedBeforeNext(t)
    for (const args of [{ text_ref: 'e5', submit_ref: 'e2' }, { next_ref: 'e2' }, { text_ref: 'e1', next_ref: 'e2' }]) {
      expect(await t.call('browser_submit', args)).toMatchObject({ isError: true, text: expect.stringContaining('never typed twice') })
    }
    expect(t.page.typings).toBe(1)
    expect(t.authority.leases).toBe(1)
    expect(t.page.published).toEqual([])
  })

  it('lets the AI click nothing but Next or Continue while the typed content is in the form: not Post, not Close, no choice', async () => {
    const t = setup()
    await typedBeforeNext(t)
    expect(await t.call('browser_click', { ref: 'e2' })).toMatchObject({ isError: true, text: expect.stringContaining('only a control named Next or Continue is clicked') })
    expect(await t.call('browser_click', { ref: 'e3' })).toMatchObject({ isError: true })
    expect(await t.call('browser_select', { ref: 'e4', option: 'Only me' })).toMatchObject({ isError: true })
    // The pictures go in before the text: none is put in once it was typed.
    expect(await t.call('browser_attach', { ref: 'e1' })).toMatchObject({ isError: true })
    expect(t.page.clicked).toEqual(['Next'])
    expect(t.page.published).toEqual([])
  })

  it('refuses the press when the page was loaded again since the text was typed: the content is not in that form', async () => {
    const t = setup()
    await typedBeforeNext(t)
    await t.call('browser_navigate', { url: PAGE })
    await t.call('browser_snapshot')
    expect(await t.call('browser_submit', { submit_ref: 'e3' })).toMatchObject({ isError: true, text: expect.stringContaining('loaded again') })
    expect(t.page.published).toEqual([])
    expect(t.authority.leases).toBe(1)
  })
})

describe('next_ref', () => {
  it('is refused, with nothing typed and no ticket, for a control that publishes, a Next that submits the form, and a post with nothing to type', async () => {
    const oneStep = setup('one-step')
    await oneStep.call('browser_snapshot')
    await oneStep.call('browser_attach', { ref: 'e1' })
    await oneStep.call('browser_snapshot')
    expect(await oneStep.call('browser_submit', { text_ref: 'e2', next_ref: 'e3' })).toMatchObject({ isError: true, text: expect.stringContaining('not a control that only goes on to the next step') })
    expect(await oneStep.call('browser_submit', { text_ref: 'e2', next_ref: 'e4' })).toMatchObject({ isError: true })
    expect(await oneStep.call('browser_submit', { text_ref: 'e2', next_ref: 'e3', submit_ref: 'e3' })).toMatchObject({ isError: true, text: expect.stringContaining('Name one control') })
    expect(oneStep.page.typings).toBe(0)
    expect(oneStep.authority.leases).toBe(0)

    const submits = setup()
    submits.page.nextSubmits = true
    await submits.call('browser_snapshot')
    await submits.call('browser_attach', { ref: 'e1' })
    await submits.call('browser_snapshot')
    expect(await submits.call('browser_submit', { text_ref: 'e2', next_ref: 'e3' })).toMatchObject({ isError: true, text: expect.stringContaining('not a submit button of the form') })
    expect(submits.authority.leases).toBe(0)

    const pictureOnly = setup('facebook', { text: '' })
    await pictureOnly.call('browser_snapshot')
    await pictureOnly.call('browser_attach', { ref: 'e1' })
    await pictureOnly.call('browser_snapshot')
    expect(await pictureOnly.call('browser_submit', { next_ref: 'e3' })).toMatchObject({ isError: true, text: expect.stringContaining('nothing to type') })
    expect(pictureOnly.authority.leases).toBe(0)
  })

  it('is told apart from a control that publishes by name and kind alone', () => {
    expect(nextControlProblem({ role: 'button', name: 'Next' })).toBeNull()
    expect(nextControlProblem({ role: 'button', name: ' Continue ' })).toBeNull()
    expect(nextControlProblem({ role: 'button', name: 'Далее' })).toBeNull()
    for (const control of [{ role: 'button', name: 'Post' }, { role: 'button', name: 'Next', submits: true }, { role: 'link', name: 'Next' }, { role: 'button', name: 'Share and continue' }, { role: 'input:submit', name: 'Next' }]) {
      expect(nextControlProblem(control), control.name).not.toBeNull()
    }
  })
})

describe('a submit with the control that publishes alone', () => {
  it('is refused for a post with text when nothing was typed before a Next: the text field must be named', async () => {
    const t = setup()
    await t.call('browser_snapshot')
    await t.call('browser_attach', { ref: 'e1' })
    await t.call('browser_click', { ref: 'e3' }) // Next, with the picture in the form and the text field empty
    await t.call('browser_snapshot')
    expect(await t.call('browser_submit', { submit_ref: 'e2' })).toMatchObject({ isError: true, text: expect.stringContaining('pass text_ref') })
    expect(t.authority.leases).toBe(0)
    expect(t.page.published).toEqual([])
  })
})

describe('the shapes that need one call are unchanged', () => {
  it('Instagram: the picture, Next by a click, then the caption and Share in one browser_submit', async () => {
    const t = setup('instagram')
    await t.call('browser_snapshot')
    expect((await t.call('browser_attach', { ref: 'e1' })).isError).toBeUndefined()
    expect((await t.call('browser_click', { ref: 'e2' })).isError).toBeUndefined()
    await t.call('browser_snapshot')
    expect((await t.call('browser_submit', { text_ref: 'e1', submit_ref: 'e2' })).isError).toBeUndefined()
    expect(t.page.published).toEqual([{ text: CAPTION, pictures: 1 }])
    expect(t.authority.leases).toBe(1)
  })

  it('Facebook without a Next step: the text field and Post in one browser_submit', async () => {
    const t = setup('one-step')
    await t.call('browser_snapshot')
    await t.call('browser_attach', { ref: 'e1' })
    await t.call('browser_snapshot')
    expect((await t.call('browser_submit', { text_ref: 'e2', submit_ref: 'e3' })).isError).toBeUndefined()
    expect(t.page.published).toEqual([{ text: CAPTION, pictures: 1 }])
    expect(t.page.typings).toBe(1)
  })
})

describe('a composer an earlier attempt left open', () => {
  it('is closed with Close and Discard, the only presses while it holds text, and nothing is published', async () => {
    const t = setup()
    t.page.text = 'An old draft from an earlier attempt.'
    await t.call('browser_snapshot')
    // Next would carry the old text on; a field holds text the mission did not type, so nothing else is pressed.
    expect(await t.call('browser_click', { ref: 'e3' })).toMatchObject({ isError: true, text: expect.stringContaining('holds text') })
    expect((await t.call('browser_click', { ref: 'e4' })).isError).toBeUndefined() // Close
    await t.call('browser_snapshot')
    expect(t.page.confirming).toBe(true)
    expect(await t.call('browser_click', { ref: 'e2' })).toMatchObject({ isError: true, text: expect.stringContaining('holds text') }) // Continue editing
    expect((await t.call('browser_click', { ref: 'e1' })).isError).toBeUndefined() // Discard
    expect(t.page.text).toBe('')
    expect(t.page.published).toEqual([])

    // Then an empty composer, and the post as the brief says.
    await t.call('browser_snapshot')
    expect((await t.call('browser_click', { ref: 'e1' })).isError).toBeUndefined() // "What's on your mind?"
    await typedBeforeNext(t)
    expect((await t.call('browser_submit', { submit_ref: 'e2' })).isError).toBeUndefined()
    expect(t.page.published).toEqual([{ text: CAPTION, pictures: 1 }])
    expect(t.page.clicked).toEqual(['Close', 'Discard', "What's on your mind?", 'Next', 'Post'])
  })

  it('is closed only by a button whose whole name closes or discards, never one that submits the form or a link', () => {
    for (const name of ['Close', 'Discard', 'Discard post', '×', 'Закрыть']) expect(closesForm({ role: 'button', name }), name).toBe(true)
    expect(closesForm({ role: 'button', name: 'Close', submits: true })).toBe(false)
    expect(closesForm({ role: 'link', name: 'Close' })).toBe(false)
    for (const name of ['Close and post', 'Post', 'Discard and share', 'Closed groups']) expect(closesForm({ role: 'button', name }), name).toBe(false)
  })
})

describe('an offer the site lays over the page after the press (Facebook\'s "Add button" / "Not now", the owner\'s decision of 2026-12-04)', () => {
  const DECLINED = 'After the press, declined the site\'s offer: "Not now"'

  it('is declined once with Not now: the post Facebook held goes out as approved, and the press is in the AI\'s steps', async () => {
    const t = setup()
    t.page.offers = 1
    t.page.preview = 'ours' // the composer still holds the approved text behind the offer
    await typedBeforeNext(t)
    const pressed = await t.call('browser_submit', { submit_ref: 'e2' })
    expect(pressed.isError).toBeUndefined()
    expect(pressed.text).toContain(DECLINE_OFFER_RULE)
    // Facebook holds the post until the offer is answered.
    expect(t.page.published).toEqual([])
    expect(t.authority.committed).toBe(true)

    await t.call('browser_snapshot')
    for (const ref of ['e6', 'e8']) expect(await t.call('browser_click', { ref }), ref).toMatchObject({ isError: true, text: expect.stringContaining('nothing more may be clicked') }) // Add button, Boost post
    const declined = await t.call('browser_click', { ref: 'e7' })

    expect(declined.isError).toBeUndefined()
    expect(declined.text).toContain(DECLINED)
    expect(t.page.published).toEqual([{ text: CAPTION, pictures: 1 }])
    expect(t.page.clicked).toEqual(['Next', 'Post', 'Not now'])
    expect(t.page.typings).toBe(1)
    expect(t.authority.leases).toBe(2)
    expect(t.said).toContain(DECLINED)
    expect(t.toolbox.steps).toContain('after the press, declined the site\'s offer: "Not now"')
    expect(t.toolbox.steps).toContain('clicked "Add button" (refused: The approved content was submitted')
  })

  it('is declined only once: the Not now of a second offer, and every other tool, is refused after it', async () => {
    const t = setup()
    t.page.offers = 2
    await typedBeforeNext(t)
    await t.call('browser_submit', { submit_ref: 'e2' })
    await t.call('browser_snapshot')
    expect((await t.call('browser_click', { ref: 'e7' })).isError).toBeUndefined()
    await t.call('browser_snapshot')

    expect(await t.call('browser_click', { ref: 'e10' })).toMatchObject({ isError: true, text: expect.stringContaining('nothing more may be clicked') }) // the second offer's Not now
    for (const [tool, args] of [['browser_select', { ref: 'e4', option: 'Only me' }], ['browser_navigate', { url: PAGE }], ['browser_attach', { ref: 'e1' }], ['browser_submit', { submit_ref: 'e2' }]] as const) {
      expect(await t.call(tool, args), tool).toMatchObject({ isError: true, text: expect.stringContaining('was submitted') })
    }
    expect(t.page.clicked).toEqual(['Next', 'Post', 'Not now'])
    expect(t.page.published).toHaveLength(1)
    expect(t.authority.leases).toBe(2)
  })

  it('takes a look after the press and a control new since it: a Not now the page had before the press follows the old rules, and is no offer after it', async () => {
    const t = setup()
    t.page.notice = true
    t.page.offers = 1
    await t.call('browser_snapshot')
    // Before the press a Not now is an ordinary click: it goes on while the form is empty, and it is not the one press after the press.
    expect((await t.call('browser_click', { ref: 'e20' })).isError).toBeUndefined()
    await typedBeforeNext(t)
    expect(await t.call('browser_click', { ref: 'e20' })).toMatchObject({ isError: true, text: expect.stringContaining('only a control named Next or Continue is clicked') })
    expect((await t.call('browser_submit', { submit_ref: 'e2' })).isError).toBeUndefined()

    // The labels the AI holds are those of its look before the press.
    expect(await t.call('browser_click', { ref: 'e7' })).toMatchObject({ isError: true, text: expect.stringContaining('look at the page with browser_snapshot first') })
    await t.call('browser_snapshot')
    expect(await t.call('browser_click', { ref: 'e20' })).toMatchObject({ isError: true, text: expect.stringContaining('was on the page before the press') })
    // Neither refusal used the press up.
    expect((await t.call('browser_click', { ref: 'e7' })).isError).toBeUndefined()
    expect(t.page.clicked).toEqual(['Not now', 'Next', 'Post', 'Not now'])
    expect(t.page.published).toEqual([{ text: CAPTION, pictures: 1 }])
    expect(t.toolbox.steps).toContain('2. clicked "Not now" |')
  })

  it('is told to the AI in its instructions, in browser_click and in the answer of the press', () => {
    const t = setup()
    expect(t.toolbox.instructions).toContain(DECLINE_OFFER_RULE)
    expect(t.toolbox.tools.find((tool) => tool.name === 'browser_click')?.description).toContain(DECLINE_OFFER_RULE)
  })
})
