// The page of the tests of a form in two steps: a composer that behaves like the site's. Not imported by production code.

import type { PageStep, PageStepResult } from '../ports'
import { FakePage } from '../testing/fakes'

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
export class ComposerPage extends FakePage {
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
    if (this.shape === 'facebook') return this.step === 1 ? this.facebookFields() : this.facebookPost()
    if (this.shape === 'instagram' && this.step === 1) return [{ ref: 'e1', role: 'input:file', name: 'Select from computer' }, { ref: 'e2', role: 'button', name: 'Next' }]
    if (this.shape === 'instagram') return [{ ref: 'e1', role: 'textarea', name: 'Write a caption...' }, { ref: 'e2', role: 'button', name: 'Share' }]
    return [
      { ref: 'e1', role: 'input:file', name: 'Photo/video' },
      { ref: 'e2', role: 'textbox', name: "What's on your mind, VIVAA?" },
      { ref: 'e3', role: 'button', name: 'Post' },
      { ref: 'e4', role: 'button', name: 'Close' }
    ]
  }

  /** The first step of Facebook's composer: the file input, the text field and Next. */
  private facebookFields(): Item[] {
    return [
      { ref: 'e1', role: 'input:file', name: 'Photo/video' },
      { ref: 'e2', role: 'textbox', name: "What's on your mind, VIVAA?" },
      { ref: 'e3', role: 'button', name: 'Next', ...(this.nextSubmits ? { submits: true } : {}) },
      { ref: 'e4', role: 'button', name: 'Close' }
    ]
  }

  /** The second step of Facebook's composer: Post, with no field unless the site keeps a preview. */
  private facebookPost(): Item[] {
    return [
      { ref: 'e1', role: 'button', name: 'Back' },
      { ref: 'e2', role: 'button', name: 'Post' },
      { ref: 'e3', role: 'button', name: 'Close' },
      { ref: 'e4', role: 'combobox', name: 'Audience' },
      ...(this.preview === 'none' ? [] : [{ ref: 'e5', role: 'textbox', name: 'Preview' }])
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
    this.presses[item.name]?.(item)
    return { status: 'done', detail: 'ok' }
  }

  /** What a press of each control does, by its name; a control that is not here does nothing. */
  private readonly presses: Record<string, (item: Item) => void> = {
    "What's on your mind?": () => void (this.open = true),
    Close: () => {
      if (this.text || this.pictures) this.confirming = true
      else this.open = false
    },
    Discard: () => {
      this.confirming = false
      this.emptyAndClose()
    },
    'Continue editing': () => void (this.confirming = false),
    Next: () => void (this.step = 2),
    Post: () => {
      if (this.offers > 0 && this.offer === 0) this.holdBehindOffer()
      else this.publish()
    },
    Share: () => this.publish(),
    'Not now': (item) => {
      // e20 is the banner of the page, not an offer.
      if (item.ref !== 'e20') this.answerOffer()
    }
  }

  private emptyAndClose(): void {
    Object.assign(this, { open: false, step: 1, text: '', pictures: 0 })
  }

  private publish(): void {
    this.published.push({ text: this.text, pictures: this.pictures })
    this.emptyAndClose()
  }

  private holdBehindOffer(): void {
    this.held = { text: this.text, pictures: this.pictures }
    this.offer = 1
  }

  /** The first answer publishes the held post; the last one closes the composer. */
  private answerOffer(): void {
    if (this.held) this.published.push(this.held)
    this.held = null
    this.offer = this.offer < this.offers ? this.offer + 1 : 0
    if (this.offer === 0) this.emptyAndClose()
  }
}
