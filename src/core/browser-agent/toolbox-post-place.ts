// The place of a post (default-location-on-published-posts-miami-fl): the application puts it on the form itself, and a place that cannot be set never
// stops the post.

import type { LocationOutcome } from '../../shared/post-location'
import { TakeoverError, type BrowserPage, type PageStep } from '../ports'
import type { McpToolResult } from '../mcp/protocol'
import { composerTextScript, findLocationControl, findPanelBack, findPlaceSearch, firstLinesScript, isLocationEntry, parseFirstLines, pickSuggestion, placeQuery, placeShownIn, samePlace, suggestionCandidates } from './place'
import { fieldValueScript } from './post-submit'
import type { PageSnapshot } from './snapshot'
import { fail, oneLine } from './toolbox-answers'
import type { MissionPage } from './toolbox-page'
import type { PostForm } from './toolbox-post-form'
import { NO_LOCATION_CONTROL, NO_PLACE_SEARCH, PLACE_NOT_OFFERED, PLACE_NOT_PRESSED, PLACE_NOT_SET, PLACE_NOT_SHOWN, PLACE_NOT_TYPED, PLACE_OPENER_FAILED, PLACE_SET } from './toolbox-words'

/** How long the site is given to list places for what was typed: its list comes from a search over the network, so it is given longer than a picker. */
const SUGGESTIONS_WAIT_MS = 8000

/** What the application answers instead of a step, when the owner's Stop or the end of the mission came while the place was being put on the post. */
type PlaceStop = { stop: string }
/** Why the place was left out, in the words of the post's result. */
type PlaceLeftOut = { reason: string }

type NamedElement = { ref: string; name: string }

/** The field the place is typed into, and the labels the page had before a panel was opened for it (null when the form has the field itself). */
interface PlaceEntry {
  entry: NamedElement
  panel: ReadonlySet<string> | null
}

/** What the choice of the place is judged by. */
interface PlaceSearch extends PlaceEntry {
  place: string
  /** The labels of the form before anything was done: an entry of the site's list, a panel's search field and its Back are new since. */
  first: ReadonlySet<string>
  /** The controls of the form, which are never an entry of the site's list. */
  exclude: ReadonlySet<string>
  /** Where the composer's own text is read from, and what it said before anything was done. */
  anchors: readonly string[]
  baseline: string | null
}

export class PostPlace {
  constructor(
    private readonly mission: MissionPage,
    private readonly form: PostForm
  ) {}

  /**
   * Puts the place the owner's settings give the post on the form, in the first browser_submit of a document, instead of typing (REQ-003). The AI named
   * the fields and the control of the form, and that is all it does: the application finds the location control itself, types the place, chooses only
   * the site's entry of exactly that place and reads back that the composer shows it. Whatever happens, the answer is no error: a place that cannot be
   * set is left out (what was typed is cleared), the reason is kept for the post's result, and the post goes on without it (DEC-001). Nothing of the
   * post is typed here and nothing that publishes is pressed, so no ticket is asked for; the AI looks again and calls browser_submit again.
   */
  async set(page: BrowserPage, named: ReadonlySet<string>, before: PageSnapshot): Promise<McpToolResult> {
    const place = this.form.approvedPlace as string
    const token = await this.mission.documentToken(page)
    const outcome = await this.placeOn(page, place, named, before)
    // The owner's Stop or the end of the mission came while the place was being set: the mission is over, and nothing is kept of a half-done step.
    if ('stop' in outcome) return fail(outcome.stop)
    this.form.keepPlace(token, outcome)
    const shown = oneLine(place, 100)
    this.mission.deps.say(outcome.attached ? `Put the place "${shown}" on the post` : `The place "${shown}" was not put on the post: ${outcome.reason}`)
    return this.mission.afterStep(page, outcome.attached ? PLACE_SET(shown) : PLACE_NOT_SET(shown, outcome.reason))
  }

  /**
   * The steps of `set`. A field named like a location field ("Add location") is typed into; a control that opens a search for a place ("Check in")
   * is pressed, and the new search field it shows is typed into. Then the site's list is waited for and the entry whose own first line is the place is
   * pressed, and nothing else; the read-back asks that the list is gone and the composer shows the place. Every step is one a person makes in the form,
   * through `pageStep`, paced like any other: never Escape, never the composer's Close or Discard, never a control that publishes, never a link that leads
   * away. `named`: the fields and the control the AI named, which are never the place's, and whose form the location control is looked for in first.
   */
  private async placeOn(page: BrowserPage, place: string, named: ReadonlySet<string>, before: PageSnapshot): Promise<LocationOutcome | PlaceStop> {
    const not = (reason: string): LocationOutcome => ({ attached: false, place, reason })
    const forms = new Set(before.elements.filter((e) => named.has(e.ref) && e.form !== undefined).map((e) => e.form as number))
    const control = findLocationControl(before.elements, named, forms)
    if (!control) return not(NO_LOCATION_CONTROL)
    const first = new Set(before.elements.map((e) => e.ref))
    const anchors = [control.ref, ...named]
    // A composer that showed the place before anything was done proves nothing by showing it afterwards.
    const baseline = await this.composerText(page, anchors)
    const field = isLocationEntry(control) ? { entry: control, panel: null } : await this.openSearch(page, control, first)
    if ('stop' in field) return field
    if ('reason' in field) return this.undo(page, null, first, not(field.reason))
    const search: PlaceSearch = { ...field, place, first, exclude: new Set([field.entry.ref, control.ref, ...named]), anchors, baseline }
    const failed = await this.typeAndChoose(page, search)
    if (failed === null) return { attached: true, place }
    return 'stop' in failed ? failed : this.undo(page, field.entry.ref, field.panel, not(failed.reason))
  }

  /** Presses the control that opens a search for a place, and finds the search field it showed. From here a panel may be open over the composer. */
  private async openSearch(page: BrowserPage, control: NamedElement, first: ReadonlySet<string>): Promise<PlaceEntry | PlaceLeftOut | PlaceStop> {
    const opened = await this.step(page, { do: 'click', ref: control.ref }, `Opened "${oneLine(control.name, 60)}" to add the place`)
    if ('stop' in opened) return opened
    if (opened.isError) return { reason: PLACE_OPENER_FAILED }
    const look = await this.mission.lookUntil(page, (snapshot) => findPlaceSearch(snapshot.elements, first) !== null)
    const entry = look ? findPlaceSearch(look.elements, first) : null
    return entry ? { entry, panel: first } : { reason: NO_PLACE_SEARCH }
  }

  /** Types the place, presses the site's entry of exactly it and reads the choice back; null when the form shows the place. */
  private async typeAndChoose(page: BrowserPage, search: PlaceSearch): Promise<PlaceLeftOut | PlaceStop | null> {
    const { place, entry } = search
    const shown = oneLine(place, 100)
    const query = placeQuery(place)
    const typed = await this.step(page, { do: 'type', ref: entry.ref, text: query }, `Typed "${oneLine(query, 100)}" into "${oneLine(entry.name, 60)}" to find the place "${shown}"`)
    if ('stop' in typed) return typed
    if (typed.isError) return { reason: PLACE_NOT_TYPED }
    const offered = await this.awaitOffer(page, search)
    if (!offered) return { reason: PLACE_NOT_OFFERED(shown) }
    const chose = await this.step(page, { do: 'click', ref: offered.ref }, `Chose the place "${shown}"`)
    if ('stop' in chose) return chose
    if (chose.isError) return { reason: PLACE_NOT_PRESSED }
    return (await this.chosen(page, search, offered.all)) ? null : { reason: PLACE_NOT_SHOWN }
  }

  /** One step of the place, paced like every action of a post mission; the owner's Stop or the end of the mission is looked at first. */
  private async step(page: BrowserPage, step: PageStep, verb: string): Promise<McpToolResult | PlaceStop> {
    await this.mission.pace()
    const over = this.mission.overNow() ?? this.mission.sessionProblem()
    if (over) return { stop: over }
    const result = await this.mission.stepOn(page, step, verb, false)
    this.mission.touched()
    return result
  }

  /**
   * Looks at the page until the site lists its entry of exactly the place, for `SUGGESTIONS_WAIT_MS`: an entry new since the first look, named with the
   * place's words, whose own first line (read from the page, not the name the snapshot runs its lines into) is the place. A list that is still loading
   * ("Miami Beach, Florida" first, the city a moment later) is looked at again. `all`: every entry of the place's words the list showed then, which the
   * read-back expects to be gone. Null when none is the place.
   */
  private async awaitOffer(page: BrowserPage, { place, first, exclude }: PlaceSearch): Promise<{ ref: string; all: ReadonlySet<string> } | null> {
    for (let waited = 0; ; waited += 500) {
      const look = await this.mission.observe(page)
      const candidates = look ? suggestionCandidates(look.elements, place, first, exclude) : []
      if (candidates.length > 0) {
        const refs = candidates.map((c) => c.ref)
        const lines = parseFirstLines(await this.readQuietly(page, firstLinesScript(refs)), refs)
        const match = lines ? pickSuggestion(candidates, lines, place) : null
        if (match) return { ref: match.ref, all: new Set(refs) }
      }
      if (waited >= SUGGESTIONS_WAIT_MS) return null
      await this.mission.deps.sleep(500)
    }
  }

  /**
   * The read-back after the entry was pressed: the entries the list showed are gone (a list that ignored the press keeps them), the search field of a panel
   * is gone with its panel, and the composer shows the place: the location field holds exactly it, or a line of the composer's text ends with it where it
   * did not before. LIVE ACCEPTANCE: how Instagram and Facebook show the chosen place is the shape these sites are known to have, not one seen live.
   */
  private async chosen(page: BrowserPage, search: PlaceSearch, offered: ReadonlySet<string>): Promise<boolean> {
    const { place, entry, panel, anchors, baseline } = search
    const gone = (snapshot: PageSnapshot): boolean => !snapshot.elements.some((e) => offered.has(e.ref) || (panel !== null && e.ref === entry.ref))
    const look = await this.mission.lookUntil(page, gone)
    if (!look || !gone(look)) return false
    if (await this.fieldShowsPlace(page, look, search)) return true
    const text = await this.composerText(page, anchors)
    return text !== null && placeShownIn(text, place) && !(baseline !== null && placeShownIn(baseline, place))
  }

  /** The field holding the place proves the choice only when it is not what the application typed (`placeQuery`): then the site wrote it. */
  private async fieldShowsPlace(page: BrowserPage, look: PageSnapshot, { place, entry, panel }: PlaceSearch): Promise<boolean> {
    if (panel !== null || samePlace(placeQuery(place), place) || !look.elements.some((e) => e.ref === entry.ref)) return false
    const held = await this.readQuietly(page, fieldValueScript(entry.ref))
    return typeof held === 'string' && samePlace(held, place)
  }

  /**
   * Leaves the form as it was before the place was tried, as far as a person can: what was typed is cleared (an empty text into the same field, while it is
   * on the page), and a panel the application opened is left by its own Back or Cancel (one that was not on the page before it was opened). Never Escape,
   * never the composer's Close or Discard, never anything that publishes. Answers `outcome`, whatever this did: the post goes on without the place.
   */
  private async undo(page: BrowserPage, typedRef: string | null, panel: ReadonlySet<string> | null, outcome: LocationOutcome): Promise<LocationOutcome> {
    if (typedRef !== null) {
      const now = await this.mission.observe(page)
      if (now?.elements.some((e) => e.ref === typedRef)) {
        const cleared = await this.step(page, { do: 'type', ref: typedRef, text: '' }, 'Cleared the place that was typed')
        if ('stop' in cleared) return outcome
      }
    }
    if (panel !== null) {
      const look = await this.mission.observe(page)
      const back = look ? findPanelBack(look.elements, panel) : null
      if (back) await this.step(page, { do: 'click', ref: back.ref }, `Pressed "${oneLine(back.name, 60)}" to leave the search for a place`)
    }
    return outcome
  }

  /** A read-only script whose answer is only a hint: a page that cannot answer it now answers nothing, and the caller judges that as "not seen". */
  private async readQuietly(page: BrowserPage, script: string): Promise<unknown> {
    try {
      return await page.read<unknown>(script)
    } catch (error) {
      if (error instanceof TakeoverError) throw error
      return null
    }
  }

  private async composerText(page: BrowserPage, anchors: readonly string[]): Promise<string | null> {
    const text = await this.readQuietly(page, composerTextScript([...anchors]))
    return typeof text === 'string' ? text : null
  }
}
