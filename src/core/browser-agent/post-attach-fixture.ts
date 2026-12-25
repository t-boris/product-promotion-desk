// The page and the tools the tests of the pictures of a post share (post-attach*.test.ts). Not imported by production code.

import { createHash } from 'node:crypto'
import { mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ControlledSession } from '../browser-session'
import type { PageStep, PageStepResult } from '../ports'
import { FakeClock, FakePage } from '../testing/fakes'
import { TicketAuthority } from '../tickets'
import type { ApprovedContent, ApprovedFile } from './post-submit'
import { TestAuthority } from './post-test-helpers'
import { BrowserToolbox } from './toolbox'

interface Item {
  ref: string
  role: string
  name: string
  near?: string
  accepts?: string
  several?: boolean
  disabled?: boolean
  submits?: boolean
}

/** A new-post wizard like the ones of the sites that take pictures: a file input, Next, a caption, Share, and decoys. */
export class WizardPage extends FakePage {
  items: Item[] = [
    { ref: 'e1', role: 'input:file', name: 'Select pictures' },
    { ref: 'e2', role: 'button', name: 'Select from computer' },
    { ref: 'e3', role: 'button', name: 'Next' },
    { ref: 'e4', role: 'textarea', name: 'Write a caption' },
    { ref: 'e5', role: 'button', name: 'Share' },
    { ref: 'e6', role: 'button', name: 'Done' },
    { ref: 'e7', role: 'button', name: 'Create' },
    { ref: 'e8', role: 'input:file', name: 'Other file input', disabled: true },
    { ref: 'e9', role: 'button', name: 'Continue' },
    { ref: 'e10', role: 'combobox', name: 'Audience' }
  ]
  fields = new Map<string, string>()
  /** Every upload step, in order: the paths it carried. */
  readonly uploaded: { ref: string; paths: string[] }[] = []
  /** What the file input holds now: an input keeps the files of its LAST step, as a real one does. */
  held: string[] = []
  /** A site that reads the files and empties the input at once (a wizard). */
  clearsInput = false
  /** Which inputs the site reads: a file put into any other changes nothing on the page. Every input, when unset. */
  readsOnly: string[] | null = null
  /** How many times the page took files and showed it (a preview, a gallery): a page that took none looks as it did. */
  taken = 0
  /** The document: a new one starts on every load but a change of the fragment. */
  document = 1
  /** What a form-aware page says about the forms of elements, by ref. */
  forms: Record<string, number> = {}
  readonly clicked: string[] = []
  /** What a press of Share published: the caption and how many pictures were in the form. */
  readonly shared: { caption: string; pictures: number }[] = []

  override async goto(url: string): Promise<void> {
    const previous = this.currentUrl
    await super.goto(url)
    this.currentUrl = url
    if (url.includes('#') && url.split('#')[0] === previous.split('#')[0]) return
    this.document += 1
    this.fields.clear()
    this.held = []
    this.taken = 0
  }
  /** A link that loads a page of its own (the document changes, the form is empty). */
  loadAnotherDocument(): void {
    this.document += 1
    this.fields.clear()
    this.held = []
    this.taken = 0
  }
  override async read<T>(script: string): Promise<T> {
    if (script.includes('ppd-document')) return String(this.document) as T
    const files = /ppd-files (e\d+)/.exec(script)
    if (files) return this.filesIn(files[1] as string) as T
    if (script.includes('ppd-form-text')) return [...this.fields].filter(([, text]) => text.trim() !== '').map(([ref, text]) => ({ ref, text })) as T
    if (script.includes('agent-snapshot')) return this.snapshot() as T
    const field = /ppd-field (e\d+)/.exec(script)
    if (field) return (this.fields.get(field[1] as string) ?? null) as T
    return undefined as T
  }
  private filesIn(ref: string): { name: string | undefined; size: number }[] | null {
    if (this.items.find((i) => i.ref === ref)?.role !== 'input:file') return null
    return this.held.map((path) => ({ name: path.split('/').pop(), size: statSync(path).size }))
  }
  private snapshot(): object {
    const text = this.taken > 0 ? `Create a post (${this.taken} upload${this.taken === 1 ? '' : 's'} shown)` : 'Create a post'
    const elements = this.items.map((i) => ({ ...i, ...(this.forms[i.ref] !== undefined ? { form: this.forms[i.ref] } : {}) }))
    return { url: this.currentUrl, title: 'New post', text, alerts: [], humanCheck: '', elements }
  }
  override async pageStep(step: PageStep): Promise<PageStepResult> {
    this.steps.push({ step, hosts: [] })
    if (!('ref' in step)) return { status: 'done', detail: 'ok' }
    const item = this.items.find((i) => i.ref === step.ref)
    if (!item) return { status: 'not_found', detail: 'no such element' }
    if (step.do === 'upload') {
      this.takeFiles(step.ref, [step.path, ...(step.also ?? [])])
      return { status: 'done', detail: 'uploaded' }
    }
    if (step.do === 'type') {
      this.fields.set(step.ref, step.text)
      return { status: 'done', detail: 'typed' }
    }
    if (step.do === 'click') this.press(step.ref)
    return { status: 'done', detail: 'ok' }
  }
  private takeFiles(ref: string, paths: string[]): void {
    this.uploaded.push({ ref, paths })
    this.held = this.clearsInput ? [] : paths
    if (this.readsOnly === null || this.readsOnly.includes(ref)) this.taken += 1
  }
  private press(ref: string): void {
    this.clicked.push(ref)
    if (ref !== 'e5') return
    this.shared.push({ caption: this.fields.get('e4') ?? '', pictures: this.held.length })
    this.fields.clear()
  }
}

let dir: string | undefined
/** The folder of the approved files of one test, made when it is first needed. */
export const filesFolder = (): string => (dir ??= mkdtempSync(join(tmpdir(), 'ppd-attach-')))
/** Every test file that uses this module gives it to `afterEach`. */
export function removeFilesFolder(): void {
  if (dir) rmSync(dir, { recursive: true, force: true })
  dir = undefined
}

export function approvedFile(name: string, bytes = name): ApprovedFile {
  const path = join(filesFolder(), name)
  writeFileSync(path, bytes)
  return { name, path, sha256: createHash('sha256').update(bytes).digest('hex') }
}

const REDDIT = 'https://fake.test/r/test'
export const content = (over: Partial<ApprovedContent> = {}): ApprovedContent => ({ kind: 'post', title: null, text: 'A caption for the picture.', link: null, destination: REDDIT, attachments: [approvedFile('first.png'), approvedFile('second.png')], ...over })

export function setup(approved: ApprovedContent = content(), url = 'https://fake.test/r/test/submit', submitName = 'Post') {
  const clock = new FakeClock()
  const tickets = new TicketAuthority(clock)
  const page = new WizardPage()
  page.currentUrl = url
  page.items[4] = { ref: 'e5', role: 'button', name: submitName }
  const session = new ControlledSession('acc', async () => page, tickets)
  const authority = new TestAuthority(tickets, approved)
  const time = { now: 10_000 }
  const reports: { status: string; reason: string }[] = []
  const toolbox = new BrowserToolbox({
    withPage: (work) => session.withAgentControl('post', work),
    hosts: ['fake.test'],
    values: {},
    sleep: async (ms) => {
      time.now += ms
    },
    say: () => undefined,
    ask: async () => 'done',
    note: () => undefined,
    report: (result) => reports.push(result),
    askWaitMs: 20,
    post: { authority, minGapMs: 2000, now: () => time.now }
  })
  return { page, authority, toolbox, reports, approved }
}
export type Setup = ReturnType<typeof setup>
export const look = (t: Setup) => t.toolbox.call('browser_snapshot', {})
export const attach = (t: Setup, ref = 'e1') => t.toolbox.call('browser_attach', { ref })
export const share = (t: Setup, extra: Record<string, unknown> = {}) => t.toolbox.call('browser_submit', { text_ref: 'e4', submit_ref: 'e5', ...extra })
export const pathsOf = (t: Setup): string[] => (t.approved.attachments as ApprovedFile[]).map((f) => f.path)
