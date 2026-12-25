// The two composers the tests of a post's place work on (post-location.test.ts). Not imported by production code.

import type { PageStep, PageStepResult } from '../ports'
import { FakePage } from '../testing/fakes'

interface Item {
  ref: string
  role: string
  name: string
  value?: string
  href?: string
}

/** An entry of a site's list of places: its first line, and the line under it ("City · Florida", an address), as a person reads it. */
interface Offer {
  first: string
  second?: string
}

interface HeldText {
  ref: string
  text: string
}

export const MIAMI = 'Miami, Florida'

/** The refs a page script was asked about (`const refs = [...]` of place.ts's scripts). */
const refsOf = (script: string): string[] => JSON.parse(/const refs = (\[[^\]]*\])/.exec(script)?.[1] ?? '[]') as string[]

const linesOf = (offer: Offer, between: string): string => [offer.first, offer.second].filter(Boolean).join(between)

/** What both composers have in common: the answers to the application's page scripts, and the steps on a page. The entries of the list of places are e20, e21... */
abstract class PlaceComposer extends FakePage {
  step: 1 | 2 = 1
  document = 1
  pictures = 0
  chosen: string | null = null
  abstract offers: Offer[]
  readonly clicked: string[] = []

  abstract items(): Item[]
  /** The composer as a loaded page shows it: empty, at its first step. */
  protected abstract reset(): void
  protected abstract heldText(): HeldText[]
  protected abstract heading(): { title: string; text: string }
  protected abstract listShown(): boolean
  protected abstract composerText(): string
  protected abstract fieldText(ref: string): string | null
  protected abstract typeInto(ref: string, text: string): void
  protected abstract press(item: Item): void

  protected offerAt(ref: string): Offer | undefined {
    return this.offers[Number(ref.slice(1)) - 20]
  }

  private firstLines(refs: string[]): Record<string, string | null> {
    return Object.fromEntries(refs.map((ref) => [ref, this.listShown() ? (this.offerAt(ref)?.first ?? null) : null]))
  }

  override async goto(url: string): Promise<void> {
    await super.goto(url)
    this.document += 1
    this.reset()
  }

  override async read<T>(script: string): Promise<T> {
    if (script.includes('ppd-document')) return String(this.document) as T
    if (script.includes('ppd-form-text')) return this.heldText() as T
    if (script.includes('agent-snapshot')) return { url: this.currentUrl, ...this.heading(), alerts: [], humanCheck: '', elements: this.items() } as T
    if (script.includes('ppd-first-lines')) return this.firstLines(refsOf(script)) as T
    if (script.includes('ppd-composer-text')) return this.composerText() as T
    const field = /ppd-field (e\d+)/.exec(script)
    if (field) return this.fieldText(field[1] as string) as T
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
      this.typeInto(step.ref, step.text)
      return { status: 'done', detail: 'typed' }
    }
    if (step.do !== 'click') return { status: 'done', detail: 'ok' }
    this.clicked.push(item.name)
    this.press(item)
    return { status: 'done', detail: 'ok' }
  }
}

/**
 * A composer like Instagram's "Create new post" dialog: the file input and Next, then the caption step with the caption box, "Add location" and Share.
 * Typing into "Add location" lists the places of `offers` under it; pressing one puts it into the field and closes the list.
 */
export class InstagramComposer extends PlaceComposer {
  caption = ''
  /** What the "Add location" field holds: what was typed, or the place chosen from the list. */
  locationValue = ''
  listOpen = false
  offers: Offer[] = [{ first: 'Miami Beach, Florida' }, { first: MIAMI, second: 'Miami, FL, USA' }, { first: 'Miami, Florida Beach Resort', second: '1 Ocean Drive' }]
  /** A site that ignores the press of an entry: the list stays open and nothing is chosen. */
  ignoresChoice = false
  /** A site whose list closes on the press without taking the choice: the field keeps what was typed. */
  dropsChoice = false
  /** A caption step with no location field at all. */
  noLocationField = false
  readonly typedIntoLocation: string[] = []
  readonly published: { caption: string; pictures: number; place: string | null }[] = []

  items(): Item[] {
    if (this.step === 1) return [{ ref: 'e1', role: 'input:file', name: 'Select from computer' }, { ref: 'e2', role: 'button', name: 'Next' }]
    const list: Item[] = [{ ref: 'e3', role: 'textbox', name: 'Write a caption...' }]
    if (!this.noLocationField) list.push({ ref: 'e4', role: 'input:text', name: 'Add location', ...(this.locationValue ? { value: this.locationValue } : {}) })
    list.push({ ref: 'e5', role: 'button', name: 'Share' })
    if (this.listOpen) this.offers.forEach((offer, i) => list.push({ ref: `e${20 + i}`, role: 'button', name: linesOf(offer, ' ') }))
    return list
  }

  protected reset(): void {
    Object.assign(this, { step: 1, pictures: 0, caption: '', locationValue: '', chosen: null, listOpen: false })
  }

  protected heldText(): HeldText[] {
    return [...(this.caption ? [{ ref: 'e3', text: this.caption }] : []), ...(this.locationValue ? [{ ref: 'e4', text: this.locationValue }] : [])]
  }

  protected heading(): { title: string; text: string } {
    return { title: 'Instagram', text: `Create new post${this.pictures > 0 ? ` (${this.pictures} photo)` : ''}` }
  }

  protected listShown(): boolean {
    return this.listOpen
  }

  /** The dialog's text: an input's value is never part of it. */
  protected composerText(): string {
    return `Create new post\nWrite a caption...\n${this.listOpen ? this.offers.map((offer) => linesOf(offer, '\n')).join('\n') : ''}`
  }

  protected fieldText(ref: string): string | null {
    if (ref === 'e3') return this.caption
    return ref === 'e4' && !this.noLocationField ? this.locationValue : null
  }

  protected typeInto(ref: string, text: string): void {
    if (ref === 'e3') this.caption = text
    if (ref !== 'e4') return
    this.typedIntoLocation.push(text)
    Object.assign(this, { locationValue: text, chosen: null, listOpen: text.trim() !== '' })
  }

  protected press(item: Item): void {
    const offer = this.offerAt(item.ref)
    if (item.name === 'Next') this.step = 2
    else if (item.name === 'Share') this.published.push({ caption: this.caption, pictures: this.pictures, place: this.chosen })
    else if (offer && this.dropsChoice) this.listOpen = false
    else if (offer && !this.ignoresChoice) Object.assign(this, { chosen: offer.first, locationValue: offer.first, listOpen: false })
  }
}

/**
 * A composer like Facebook's: the file input, the text field, "Check in", Next (or Post, in one step) and Close. "Check in" opens a panel over the
 * composer with Back, a search field "Where are you?" and the places near by; typing lists the places of `offers` as options. Choosing one closes the
 * panel, and the composer says "VIVAA is in <place>." with a link to the place's page.
 */
export class FacebookComposer extends PlaceComposer {
  text = ''
  panelOpen = false
  searched = ''
  offers: Offer[] = [{ first: MIAMI, second: 'City · Florida' }, { first: 'Miami Beach, Florida', second: 'City · Florida' }, { first: 'Miami Gardens, Florida', second: 'City · Florida' }]
  /** Typing the text of the post loads the page again (a site that reloads its composer): the press is then in a document the place was never tried in. */
  reloadsOnType = false
  readonly published: { text: string; pictures: number; place: string | null }[] = []

  constructor(readonly shape: 'next' | 'one-step' = 'next') {
    super()
  }

  items(): Item[] {
    if (this.step === 2) return [{ ref: 'e1', role: 'button', name: 'Back' }, { ref: 'e2', role: 'button', name: 'Post' }, { ref: 'e3', role: 'button', name: 'Close' }]
    if (this.panelOpen) return this.panelItems()
    return [
      { ref: 'e1', role: 'input:file', name: 'Photo/video' },
      { ref: 'e2', role: 'textbox', name: "What's on your mind, VIVAA?" },
      { ref: 'e3', role: 'button', name: 'Check in' },
      { ref: 'e4', role: 'button', name: this.shape === 'next' ? 'Next' : 'Post' },
      { ref: 'e5', role: 'button', name: 'Close' },
      ...(this.chosen ? [{ ref: 'e6', role: 'link', name: this.chosen, href: 'https://www.facebook.com/pages/Miami-Florida/108' }] : [])
    ]
  }

  private panelItems(): Item[] {
    const near: Item[] = [{ ref: 'e12', role: 'option', name: 'Brickell City Centre Shopping mall' }]
    const found = this.searched.trim() !== '' ? this.offers.map((offer, i) => ({ ref: `e${20 + i}`, role: 'option', name: linesOf(offer, ' ') })) : near
    return [{ ref: 'e10', role: 'button', name: 'Back' }, { ref: 'e11', role: 'input:search', name: 'Where are you?', ...(this.searched ? { value: this.searched } : {}) }, ...found]
  }

  /** The first step with nothing over it: the text field can be seen. */
  private textShown(): boolean {
    return !this.panelOpen && this.step === 1
  }

  protected reset(): void {
    Object.assign(this, { step: 1, pictures: 0, text: '', panelOpen: false, searched: '', chosen: null })
  }

  protected heldText(): HeldText[] {
    return [...(this.textShown() && this.text ? [{ ref: 'e2', text: this.text }] : []), ...(this.panelOpen && this.searched ? [{ ref: 'e11', text: this.searched }] : [])]
  }

  protected heading(): { title: string; text: string } {
    return { title: 'Facebook', text: `Create post${this.pictures > 0 ? ` (${this.pictures} photo shown)` : ''}` }
  }

  protected listShown(): boolean {
    return this.panelOpen
  }

  protected composerText(): string {
    if (this.panelOpen) return `Search for location\n${this.items().filter((i) => i.role === 'option').map((i) => i.name).join('\n')}`
    return `Create post\nVIVAA\n${this.chosen ? `VIVAA is in ${this.chosen}.\n` : ''}Add to your post`
  }

  protected fieldText(ref: string): string | null {
    if (ref === 'e2' && this.textShown()) return this.text
    return ref === 'e11' && this.panelOpen ? this.searched : null
  }

  protected typeInto(ref: string, text: string): void {
    if (ref === 'e11' && this.panelOpen) this.searched = text
    else if (ref === 'e2') {
      this.text = text
      if (this.reloadsOnType) this.document += 1
    }
  }

  protected press(item: Item): void {
    if (item.name === 'Check in') this.panelOpen = true
    else if (item.name === 'Back' && this.panelOpen) Object.assign(this, { panelOpen: false, searched: '' })
    else if (item.role === 'option') this.choose(this.offerAt(item.ref))
    else if (item.name === 'Next') this.step = 2
    else if (item.name === 'Post') this.published.push({ text: this.text, pictures: this.pictures, place: this.chosen })
  }

  private choose(offer: Offer | undefined): void {
    if (offer) Object.assign(this, { chosen: offer.first, panelOpen: false, searched: '' })
  }
}
