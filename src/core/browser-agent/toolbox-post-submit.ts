// browser_submit (post missions): the one road to a publication. The AI names the fields and the control, never gives a text; what is wrong with its
// labels or with the page is refused here, before a ticket is asked for.

import type { BrowserPage } from '../ports'
import type { McpToolResult } from '../mcp/protocol'
import { DECLINE_OFFER_RULE } from './post-submit'
import type { PageSnapshot } from './snapshot'
import { NOTHING_USABLE, REF, elementIn, fail, str } from './toolbox-answers'
import type { MissionPage } from './toolbox-page'
import { changedFile } from './toolbox-post-attach'
import type { PostForm } from './toolbox-post-form'
import { PostPlace } from './toolbox-post-place'
import { PostPress } from './toolbox-post-press'
import type { Part, Submission } from './toolbox-post-target'
import { SUBMITTED, TYPED_ALREADY, TYPED_GONE } from './toolbox-words'

/** A part of the approved content, and the label the AI gave for its field ('' when it gave none). */
interface WantedPart {
  name: Part['name']
  value: string | null
  ref: string
}

/** The one control the AI named, and whether it is the form's Next step. */
interface NamedControl {
  ref: string
  next: boolean
}

export class PostSubmit {
  private readonly press: PostPress
  private readonly place: PostPlace

  constructor(
    private readonly mission: MissionPage,
    private readonly form: PostForm
  ) {
    this.press = new PostPress(mission, form)
    this.place = new PostPlace(mission, form)
  }

  /**
   * The one road to a publication: types the approved content (the AI names the fields, never gives a text), reads every field back,
   * looks at the page once more and presses the control, all while the application holds a ticket for exactly this content. Refuses,
   * without asking for a ticket, whatever is wrong with the page or the arguments; refuses without pressing when the fields do not hold
   * the approved text or the page changed for the worse. `committed` on the authority is the point of no return.
   *
   * A form whose text field and control that publishes are on different steps (Facebook's composer: the text and the pictures, then Next, then Post)
   * is published in two calls. With the fields and `next_ref` the application types and reads back as always, and then presses that Next instead of a
   * control that publishes: no point of no return is taken, and what was typed is kept for this document (`typedAhead`). With `submit_ref` alone it
   * presses the control that publishes, under a ticket, after the same looks as a whole submission. The content is typed once, and the control that
   * publishes is pressed by browser_submit alone (DEC-051).
   */
  async submit(args: Record<string, unknown>): Promise<McpToolResult> {
    const wanted = this.wantedParts(args)
    const control = namedControl(args)
    if ('problem' in control) return fail(control.problem)
    // The content was typed before the form's Next step and is still in this document: only the press that publishes is left.
    if (this.form.typedAhead !== null && (await this.mission.deps.withPage((page) => this.form.typedInForm(page))) !== null) return this.pressAfterNext(control, wanted)
    // What stopped an earlier call is not what stops this one.
    this.form.topicProblemSeen = null
    const read = this.partsToType(wanted, control.next)
    if ('problem' in read) return fail(read.problem)
    const problem = this.labelsProblem(read.parts, control)
    if (problem) return fail(problem)

    // Everything that depends on the state of the mission or of the page is decided in the page's own queue, in turn (see `MissionPage.acting`).
    return this.mission.acting(async (page) => {
      // A call that waited its turn behind one that typed the content before a Next: the content is never typed twice.
      if (await this.form.typedInForm(page)) return fail(TYPED_ALREADY)
      return this.submitOn(page, { parts: read.parts, control: control.ref, next: control.next, typed: null })
    })
  }

  /** The topic is typed first: a site that offers topics while one is typed closes its list when the next field is typed into. */
  private wantedParts(args: Record<string, unknown>): WantedPart[] {
    const content = this.form.content
    return [
      { name: 'topic', value: content.topicTag ?? null, ref: str(args.topic_ref) },
      { name: 'title', value: content.title, ref: str(args.title_ref) },
      { name: 'text', value: content.text, ref: str(args.text_ref) },
      { name: 'link', value: content.link, ref: str(args.link_ref) }
    ]
  }

  /** The second call of a form in two steps: only the control that publishes is named, and nothing is typed. */
  private async pressAfterNext(control: NamedControl, wanted: WantedPart[]): Promise<McpToolResult> {
    if (control.next || wanted.some((part) => part.ref !== '')) return fail(TYPED_ALREADY)
    if (!REF.test(control.ref)) return fail('submit_ref must be a label from browser_snapshot, like e12.')
    return this.mission.acting(async (page) => {
      // The page may have been loaded again while this call waited for its turn: the typed content is then gone with it.
      const typed = await this.form.typedInForm(page)
      if (!typed) return fail(TYPED_GONE)
      return this.submitOn(page, { parts: [], control: control.ref, next: false, typed })
    })
  }

  /** The approved parts with the fields they go into: a field for each part there is, and none for a part there is not. */
  private partsToType(wanted: WantedPart[], next: boolean): { parts: Part[] } | { problem: string } {
    const parts: Part[] = []
    for (const { name, value, ref } of wanted) {
      if (value && value.trim() !== '') {
        if (!ref) return { problem: this.fieldMissing(name, next) }
        parts.push({ name, value, ref })
      } else if (ref) {
        return { problem: `The approved content has no ${name}: leave ${name}_ref out.` }
      }
    }
    return { parts }
  }

  private fieldMissing(name: Part['name'], next: boolean): string {
    // Typed before a Next of a page that was loaded since: the AI meant the second call, and the content is not in the form any more.
    if (this.form.typedAhead !== null && !next) return TYPED_GONE
    if (name === 'topic') this.form.topicProblemSeen = 'the AI found no topic field in the form.'
    return `The approved content has a ${name}: pass ${name}_ref, the label of the field it goes into (when that field is on an earlier step of the form than the control that publishes, call browser_submit on that step with it and next_ref first). When the form has no such field, call report_result with needs_owner and say so: the application never publishes part of the approved content.`
  }

  private labelsProblem(parts: Part[], control: NamedControl): string | null {
    const pictures = this.form.content.attachments ?? []
    if (parts.length === 0 && pictures.length === 0) return 'There is nothing to publish.'
    if (control.next && parts.length === 0) return 'next_ref is for a form whose fields are typed before its Next step, and the approved post has nothing to type. Go on with browser_click on Next, then call browser_submit with submit_ref only.'
    const refs = [...parts.map((p) => p.ref), control.ref]
    if (refs.some((r) => !REF.test(r))) return 'Every label must be one from browser_snapshot, like e12 (submit_ref or next_ref, and the field labels).'
    if (new Set(refs).size !== refs.length) return 'The fields and the control must be different elements.'
    return null
  }

  /** One submission on the page in hand: the checks before a ticket is asked for, the place of the post when it is still to be set, then the lease. */
  private async submitOn(page: BrowserPage, submission: Submission): Promise<McpToolResult> {
    const refs = [...submission.parts.map((p) => p.ref), submission.control]
    const pictures = await this.picturesProblem(page)
    if (pictures) return fail(`Nothing was submitted: ${pictures}`)
    const unseen = refs.find((r) => !elementIn(this.mission.shown, r))
    if (unseen !== undefined) return fail(`Look at the page first (browser_snapshot): ${unseen} is not on the page you have seen.`)
    const before = await this.mission.observe(page)
    if (!before) return fail(NOTHING_USABLE)
    const problem = await this.formProblem(page, before, submission)
    if (problem) return fail(`Nothing was submitted: ${problem}`)
    // The place the owner's settings give a post goes on first, by the application, in the first browser_submit of each document that would type now:
    // everything above holds for it too (the right page, the AI's labels, the pictures in, no foreign text). That call does only this and asks for no
    // ticket; the next one types and presses as always. A call after a Next has nothing left to type, and the place went on before that Next.
    if (this.form.approvedPlace !== null && submission.typed === null && !(await this.form.placeTried(page))) return this.place.set(page, new Set(refs), before)
    return this.pressUnderTicket(page, submission, elementIn(before, submission.control)?.name || submission.control)
  }

  /**
   * The approved pictures are in the form of this document first: the control is not pressed for a post that would go out without them, nor on
   * a page that was loaded again since they were put in (its form is empty). They are read from disk once more: what goes in is what was approved.
   */
  private async picturesProblem(page: BrowserPage): Promise<string | null> {
    const pictures = this.form.content.attachments ?? []
    if (pictures.length === 0) return null
    if (!(await this.form.picturesInForm(page))) return 'the approved pictures are not in the form of this page yet (they were not put in, or the page was loaded again since). Put them in with browser_attach first.'
    return changedFile(pictures)
  }

  private async formProblem(page: BrowserPage, before: PageSnapshot, submission: Submission): Promise<string | null> {
    const problem = this.form.pageProblem(before, true) ?? this.form.targetProblem(before, submission, false) ?? this.form.gaps(before, submission)
    // Before the press after a Next: the fields this step shows hold the approved content or nothing (Facebook's step shows none), never anything else.
    return problem ?? this.form.foreignText(page, submission.typed ?? submission.parts)
  }

  private async pressUnderTicket(page: BrowserPage, submission: Submission, label: string): Promise<McpToolResult> {
    const leased = await this.form.setup.authority.lease((lease) => this.press.typeAndPress(page, submission, label, lease))
    this.mission.touched()
    if (!leased.ok) return fail(`Nothing was submitted: ${leased.reason}`)
    if (leased.value.unclear) return fail(leased.value.unclear)
    if (leased.value.refused) return fail(`Nothing was submitted: ${leased.value.refused}`)
    if (submission.next) {
      return this.mission.afterStep(
        page,
        `The application typed the approved content, read it back and pressed "${label}". Nothing is published yet: look at the page with browser_snapshot and call browser_submit with submit_ref only, the label of the control that publishes (Post, Share).`
      )
    }
    return this.mission.afterStep(page, `The application ${submission.typed ? 'pressed' : 'typed the approved content and pressed'} "${label}". ${SUBMITTED} ${DECLINE_OFFER_RULE}`)
  }
}

function namedControl(args: Record<string, unknown>): NamedControl | { problem: string } {
  const submitRef = str(args.submit_ref)
  const nextRef = str(args.next_ref)
  if (submitRef !== '' && nextRef !== '') return { problem: 'Name one control: next_ref when the form goes on to a step where the control that publishes is, or submit_ref for the control that publishes. Nothing was typed or pressed.' }
  if (submitRef === '' && nextRef === '') return { problem: 'Name the labels of the fields and of one control: submit_ref, the control that publishes, or next_ref, the Next or Continue of a form whose fields are on a step before it. Nothing was typed or pressed.' }
  return nextRef !== '' ? { ref: nextRef, next: true } : { ref: submitRef, next: false }
}
