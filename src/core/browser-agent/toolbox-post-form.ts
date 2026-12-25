// The form of a post mission: what the application has put into it so far (pictures, typed text, the place), and what may be clicked on its page. While
// anything of the post is in the form, the AI's own clicks only go forward; the press that publishes is browser_submit's.

import type { LocationOutcome } from '../../shared/post-location'
import type { BrowserPage } from '../ports'
import type { McpToolResult } from '../mcp/protocol'
import { flairShown, requiredUnmet } from './flair'
import { isLocationControl, samePlace } from './place'
import { changesPostSettings, changesProfile, closesForm, communitiesShown, communityOf, composePageOf, describeHeld, destinationMatches, looksLikeProgress, neverClicked, nextControlProblem, onComposePage, opensFileChooser, platformWarning, sameContent, type ApprovedContent, type PostSetup } from './post-submit'
import type { PageSnapshot, SnapshotElement } from './snapshot'
import { GONE, NOTHING_USABLE, displayAddress, elementIn, fail, hostAllowed, oneLine } from './toolbox-answers'
import type { MissionPage } from './toolbox-page'
import { TEXT_ENTRY_ROLE, targetProblem, type ExpectedText, type Submission, type TypedPart } from './toolbox-post-target'
import { placeOf } from './toolbox-post-tools'
import { CONTENT_IN_FORM, CONTENT_IN_FORM_CHOICE, FIELDS_UNREADABLE, FILE_CHOOSER, FORM_HOLDS_TEXT, NOT_PUBLISHED_HERE, PICTURE_IN_FORM, PICTURE_IN_FORM_CHOICE, PLACE_BY_SUBMIT, PLACE_NOT_RUN, POST_SETTING_CONTROL, PROFILE_UNTOUCHED } from './toolbox-words'
import { HUMAN_CHECK_LEAD, SITE_WARNING_LEAD } from './trace'

/** A control a click would reach, as the words that guard it read it. */
type Clicked = Pick<SnapshotElement, 'role' | 'name' | 'submits'>

export class PostForm {
  /**
   * Post missions: the approved pictures were put into the form of this document (`token`: see DOCUMENT_TOKEN_SCRIPT), and the form the file input was
   * in, when the page marks forms. It is true only while the document is the same: a page that was loaded again has an empty form. While it is true, the
   * AI's own clicks are those that go on to a next step, and no others.
   */
  attached: { token: string; form: number | undefined } | null = null
  /**
   * Post missions: the approved content was typed into the fields of this document and read back, and the form's Next step was pressed (browser_submit
   * with next_ref): only the press of the control that publishes is left, and nothing is typed again. Like `attached`, it holds only while the document
   * is the same (`token`); `parts` are what was typed, for the look at the page before that press.
   */
  typedAhead: { token: string; parts: TypedPart[] } | null = null
  /**
   * Post missions: the labels of the last look before the press that published, and the document they belong to. A label numbers an element for as
   * long as its document lives, so a control of an offer the site laid over the page after the press has a label this list does not hold.
   */
  beforePress: { token: string; refs: ReadonlySet<string> } | null = null
  /** Post missions: the one press after the press that published was made (`declineOffer`). Every click after it is refused. */
  offerDeclined = false
  /** The control of the form that is marked required and that nothing approved answers, when a submit was refused for it. */
  requiredSeen: string | null = null
  /** Why the approved topic could not be put into the form at the last browser_submit, in the application's own words; null when that was not what stopped it. */
  topicProblemSeen: string | null = null
  /** Safe structural diagnostics of the last text field submitted (method, counter, placeholder, DOM role/focus — never user text). */
  submitDiag: string | null = null
  /**
   * Post missions with a place (`ApprovedContent.location`): what became of it in each document the first browser_submit ran in (`PostPlace.set`), by the
   * document's token. A page that was loaded again has an empty form, so the place is put on it again; the outcome of the document the post was
   * pressed in is the one the post's result shows. `lastPlace` is the latest, for a mission that pressed nothing.
   */
  private readonly placesByDocument = new Map<string, LocationOutcome>()
  private lastPlace: LocationOutcome | null = null

  constructor(private readonly mission: MissionPage) {}

  /** What the mission was given to publish; asked for only in a post mission. */
  get setup(): PostSetup {
    return this.mission.deps.post as PostSetup
  }

  get content(): ApprovedContent {
    return this.setup.authority.content
  }

  // ───────────────────────── what is in the form ─────────────────────────

  /** Whether the approved pictures are in the form of the page as it is now: they were put in, and it is the same document (not one loaded since). */
  async picturesInForm(page: BrowserPage): Promise<boolean> {
    return this.attached !== null && this.attached.token === (await this.mission.documentToken(page))
  }

  /** What was typed before the form's Next step, when it is in the form of the page as it is now (the same document); null otherwise. */
  async typedInForm(page: BrowserPage): Promise<TypedPart[] | null> {
    if (this.typedAhead === null) return null
    return this.typedAhead.token === (await this.mission.documentToken(page)) ? this.typedAhead.parts : null
  }

  /** The place the owner's settings give this post (`ApprovedContent.location`); null for a reply, a post without one, and every other mission. */
  get approvedPlace(): string | null {
    return this.mission.deps.post ? placeOf(this.content) : null
  }

  /** Whether the place was tried on the form of this document already: it is tried once in each (a page loaded again has an empty form). */
  async placeTried(page: BrowserPage): Promise<boolean> {
    return this.placesByDocument.has(await this.mission.documentToken(page))
  }

  keepPlace(token: string, outcome: LocationOutcome): void {
    this.placesByDocument.set(token, outcome)
    this.lastPlace = outcome
  }

  /** The place, when the application put it on the form of this document and read it back: then a location field that holds it holds the application's own text. */
  private async placeHeld(page: BrowserPage): Promise<string | null> {
    if (![...this.placesByDocument.values()].some((outcome) => outcome.attached)) return null
    const outcome = this.placesByDocument.get(await this.mission.documentToken(page))
    return outcome?.attached ? outcome.place : null
  }

  /**
   * What became of the place: once the control that publishes was pressed, the outcome in the document it was pressed in (`beforePress`), and when the
   * place was never tried there, that it did not run (the post went out without it); before a press, the latest outcome, if the step ran at all.
   */
  placeOutcome(): LocationOutcome | undefined {
    const place = this.approvedPlace
    if (place === null) return undefined
    if (this.setup.authority.committed) {
      const atPress = this.beforePress ? this.placesByDocument.get(this.beforePress.token) : undefined
      return atPress ?? { attached: false, place, reason: PLACE_NOT_RUN }
    }
    return this.lastPlace ?? undefined
  }

  // ───────────────────────── the page and the form, before a submission ─────────────────────────

  /** What is wrong with the page for publishing now (not the platform, not the destination, a human check, a warning of the site), or null. */
  pageProblem(snapshot: PageSnapshot, publishing = false): string | null {
    const { hosts } = this.mission.deps
    const content = this.content
    if (!hostAllowed(snapshot.url, hosts)) return `The page is not on the platform (${hosts.join(', ')}). Use browser_navigate to go back.`
    if (!destinationMatches(snapshot.url, content.destination, content.kind, hosts, this.setup.places)) {
      return `This page is not where the approved ${content.kind} goes (${displayAddress(content.destination)}). Open that page with browser_navigate and find the form there.`
    }
    return (publishing && content.kind === 'post' ? composeProblem(snapshot, content.destination) : null) ?? siteProblem(snapshot)
  }

  /**
   * What the form asks that the approved content does not answer, or null: the approved flair is not set in it, or a control of the form is marked
   * required (a star on a picker, a list that is required and empty) and nothing the application fills is an answer to it. Judged on a fresh look,
   * before anything is typed or pressed, and again after the typing: a press the site is sure to refuse is not made (it would leave a result that
   * nobody can read back), and the control is named so that the owner can answer it in the post.
   */
  gaps(snapshot: PageSnapshot, { parts, control }: Submission): string | null {
    const flair = this.mission.deps.post?.authority.content.flair
    if (flair && !flairShown(snapshot.elements, flair)) {
      return `the approved flair "${flair}" is not set in the form. Call browser_flair with the control that opens the flair picker first. Nothing was pressed.`
    }
    const unmet = requiredUnmet(snapshot.elements, new Set([control, ...parts.map((p) => p.ref)]))
    if (unmet) {
      this.requiredSeen = unmet.name.trim()
      return `the form marks "${unmet.name.trim()}" as required, and nothing the owner approved answers it, so the site would refuse the post. Nothing was pressed. Do not choose it yourself: call report_result with needs_owner and say which control it is.`
    }
    return null
  }

  /** Why the fields and the control of a submission are not the ones to type into and press, on this look at the page, or null (`targetProblem`). */
  targetProblem(snapshot: PageSnapshot, submission: Submission, filled: boolean): string | null {
    return targetProblem({
      snapshot,
      shown: this.mission.shown,
      submission,
      filled,
      content: this.content,
      pictureForm: this.attached?.form,
      topicProblem: (why) => {
        this.topicProblemSeen = why
      }
    })
  }

  /**
   * Why the form is not the approved content alone, or null: text in a field the approved content does not use (an address that
   * prefilled a title or a link, a draft the site restored), found anywhere on the page. A field the application types into, and a
   * mirror of the approved text that an editor keeps (a hidden textarea), are not foreign.
   */
  async foreignText(page: BrowserPage, parts: readonly ExpectedText[]): Promise<string | null> {
    const held = await this.mission.heldText(page)
    if (held === null) return FIELDS_UNREADABLE
    // The place the application put on this form (`PostPlace.set`) is held by its location field: it is the application's own text, as the typed parts are.
    // Only exactly that place, and only once it was set and read back in this document: anything else in a field stays foreign.
    const place = await this.placeHeld(page)
    const foreign = held.filter((h) => !(h.ref !== null && parts.some((p) => p.ref === h.ref)) && !parts.some((p) => sameContent(h.text, p.value)) && !(place !== null && samePlace(h.text, place)))
    if (foreign.length === 0) return null
    return `a field of the form holds text (${describeHeld(foreign)}) that is not part of the approved content (the address, the site or someone else filled it in). Nothing was typed or pressed. Open the page again with browser_navigate to start with an empty form; if the text comes back, call report_result with needs_owner.`
  }

  // ───────────────────────── the AI's own clicks ─────────────────────────

  /**
   * What stands between the AI's own click or choice in a post mission and the page, before the held-text check (`handsOff`, which every caller
   * runs next): it is made only on the page of the approved destination (the fence browser_submit has), and never on a control that joins,
   * follows, votes, blocks, deletes, reports or grants access, nor on one that sets the community, flair, tags, NSFW, spoiler, a schedule, a
   * crosspost or the profile a post goes out as (`changesPostSettings`): the address is fenced, the rest of the form is left as the site gave
   * it, and a site that needs one of them ends the mission as needs_owner. Judged on a fresh look and on what the AI was shown, so a page that
   * was renumbered cannot turn a control into something else; a choice in a list is judged by its option too.
   * A control named like one that publishes (Reply, Comment, Add a comment, Post) is NOT refused here: its name does not tell a control that
   * publishes from one that opens the form (on Reddit's current layout the control that opens the reply form is a button named "Reply"). The
   * application types only inside browser_submit, so while every field of the page is empty a press of any control can only open a form, and
   * `handsOff` refuses this click, like every other, the moment a field holds text or cannot be read. The press that publishes is the one
   * browser_submit makes, and the AI makes none (DEC-051).
   * LIVE ACCEPTANCE: these words, and the community field read back in `pageProblem`, are those of Reddit's layouts as far as they are known
   * from the connector; they must be checked on a real compose page, which shows what a picker and a community field are really called and
   * whether the form shows the community at all. Null when the click may go on.
   */
  async clickProblem(page: BrowserPage, reference: string, option?: string): Promise<McpToolResult | null> {
    if (!this.mission.deps.post) return null
    const now = await this.mission.observe(page)
    if (!now) return fail(NOTHING_USABLE)
    // The same fence as browser_submit has: the platform's host fences every step, and only the page of the approved destination is worked on.
    const wrong = this.pageProblem(now)
    if (wrong) return fail(wrong)
    // A ref that is not on the page now cannot be judged, so it is not clicked: the check below is of what the control is now.
    const fresh = elementIn(now, reference)
    if (!fresh) return fail(GONE(reference))
    const named = [fresh, elementIn(this.mission.shown, reference)].filter((e) => e !== undefined)
    const refusal = this.controlRefusal(named, option) ?? (await this.filledFormRefusal(page, named, option))
    return refusal === null ? null : fail(refusal)
  }

  /** Why the control itself is never the AI's to click, whatever the form holds. `named`: the control as it is now and as the AI was shown it. */
  private controlRefusal(named: SnapshotElement[], option: string | undefined): string | null {
    // The control, and for a choice in a list the option the AI names: the application opens a list that is not a plain one and clicks the
    // option with that text, so the option is a click too and is judged by what it says, as a button is (an item of a menu is one).
    const clicked: Clicked[] = option === undefined ? named : [...named, { role: 'button', name: option, submits: false }]
    if (clicked.some((e) => opensFileChooser(e))) return FILE_CHOOSER
    // The place of a post is the application's to put on it (in browser_submit), as the flair and the topic are: the AI's own click in a location field
    // or on "Check in" could choose another place, and a refusal that says "a person must continue" would stop a post a place never stops.
    if (this.approvedPlace !== null && named.some((e) => isLocationControl(e))) return PLACE_BY_SUBMIT
    // A click on a text box only puts the cursor in it: what the site calls the box says nothing about what a click does. Reddit's comment box is
    // named "Join the conversation", and the words of `deedRefusal` (join, follow, vote, report, bio...) are for the controls that DO those things.
    const focusOnly = option === undefined && named.every((e) => TEXT_ENTRY_ROLE.test(e.role))
    const deed = focusOnly ? null : deedRefusal(clicked)
    if (deed) return deed
    return clicked.some((e) => changesPostSettings(e)) ? POST_SETTING_CONTROL : null
  }

  /** Why the control is not clicked while content of this mission is in the form: from there only a step forward goes on. */
  private async filledFormRefusal(page: BrowserPage, named: SnapshotElement[], option: string | undefined): Promise<string | null> {
    // A picture in the form is content that no check of "does a form hold text" can see, so from here only a step forward is recognised.
    if (await this.picturesInForm(page)) {
      if (option !== undefined) return PICTURE_IN_FORM_CHOICE
      if (!named.every((e) => looksLikeProgress(e.name))) return PICTURE_IN_FORM
    }
    // So is the approved text once it was typed before the form's Next step: the step that shows the control that publishes may hold no field at all
    // (Facebook's), so every field is empty there, and a click of the AI's own on "Post" would publish without a ticket. Only a Next as browser_submit
    // would press it (a button that does not submit the form) goes on.
    if (await this.typedInForm(page)) {
      if (option !== undefined) return CONTENT_IN_FORM_CHOICE
      if (!named.every((e) => nextControlProblem(e) === null)) return CONTENT_IN_FORM
    }
    return null
  }

  /**
   * Whether the AI's click closes or discards a form that holds content this mission did not put there (a composer an earlier attempt left open, a
   * draft the site restored): then it goes on while a field holds text, because a discard publishes nothing. Judged on the fresh look of
   * `clickProblem` and on what the AI was shown; content of this mission's own in the form (its pictures, its typed text) has been refused there
   * already, for any control but Next and Continue.
   */
  discardsForeignForm(reference: string): boolean {
    if (!this.mission.deps.post) return false
    const named = [elementIn(this.mission.last, reference), elementIn(this.mission.shown, reference)]
    return named.every((e) => e !== undefined && closesForm(e))
  }

  /**
   * A click or a choice of the AI's own in a post mission is allowed only while no form on the page holds text. So whatever it presses,
   * nothing can be published by it: the text of a publication is typed by `browser_submit` under a ticket and by nothing else, and text
   * that got into a form another way (an address that prefilled it, a draft the site restored, what the owner left there, what a
   * failed read-back left typed) is not published by a press nobody holds a ticket for. Null when the click may go on.
   */
  async handsOff(page: BrowserPage, own: readonly TypedPart[] = []): Promise<McpToolResult | null> {
    if (!this.mission.deps.post) return null
    const read = await this.mission.heldText(page)
    if (read === null) return fail(FIELDS_UNREADABLE)
    // `own`: the approved content the application typed before the form's Next, which is held by its own fields until that Next is pressed. It is not
    // text a click could publish unseen: while it is in the form `clickProblem` lets through nothing but a Next or a Continue. The place the
    // application put on this form is its own too: a location field holds it, and nothing else of the post.
    const place = await this.placeHeld(page)
    const held = read.filter((h) => !own.some((part) => sameContent(h.text, part.value)) && !(place !== null && samePlace(h.text, place)))
    if (held.length > 0) return fail(FORM_HOLDS_TEXT.replace('A field on this page holds text,', `A field on this page holds text (${describeHeld(held)}),`))
    return null
  }
}

/** A control that changes the account's profile, or joins, follows, votes, deletes and the like. */
function deedRefusal(clicked: Clicked[]): string | null {
  if (clicked.some((e) => changesProfile(e.name))) return PROFILE_UNTOUCHED
  return clicked.some((e) => neverClicked(e.name)) ? NOT_PUBLISHED_HERE : null
}

/** Why a new post cannot be published from this page of the community, or null. */
function composeProblem(snapshot: PageSnapshot, destination: string): string | null {
  // A new post is published from the community's compose page: the community's own page, or one of its other pages, has no such form.
  if (!onComposePage(snapshot.url, destination)) {
    const compose = composePageOf(destination)
    return `A new post is published from the community's submit page (${compose ? `/${compose.join('/')}` : 'its submit page'}), and this is not it. Open it with browser_navigate (or the "Create post" link), leave the form empty and call browser_submit there.`
  }
  // The form's own community, when a field of the page says it clearly, is the approved one: the address is not the whole form.
  const community = communityOf(destination)
  const other = community ? communitiesShown(snapshot.elements).find((shown) => shown !== community) : undefined
  if (community && other) return `The form's community field shows r/${other}, and the approved post goes to r/${community}. Nothing was typed. Do not change the field: call report_result with needs_owner and say so.`
  return null
}

/** What the site itself shows against going on: a check only a person can do, or a warning. */
function siteProblem(snapshot: PageSnapshot): string | null {
  if (snapshot.humanCheck) return `${HUMAN_CHECK_LEAD} (${snapshot.humanCheck}). Only a person can do it: call ask_owner, then look at the page again.`
  const warning = platformWarning(snapshot.alerts)
  if (warning) return `${SITE_WARNING_LEAD}: "${oneLine(warning, 160)}". Publishing now is unwise: do not try again, call report_result with needs_owner and say what the site shows.`
  return null
}
