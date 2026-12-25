// The part of a submission that holds the ticket (post missions): type the approved content, read it back, look at the page again, press the control.
// Nothing is waited for between the last look and the press, and `commit` is the point of no return.

import { SessionChangedError, type BrowserPage } from '../ports'
import { blurFieldScript, captionCounterScript, fieldValueScript, sameContent, type SubmitLease } from './post-submit'
import { markComposerScript } from './post-sending'
import type { PageSnapshot } from './snapshot'
import { elementIn } from './toolbox-answers'
import type { MissionPage } from './toolbox-page'
import type { PostForm } from './toolbox-post-form'
import type { Part, Submission } from './toolbox-post-target'
import { SESSION_MOVED } from './toolbox-words'

/** How long the control that publishes is given to turn on after the application typed the fields: a form keeps it off until its required fields hold text and its pictures have been read. */
const CONTROL_ENABLE_MS = 15_000

/** Why it stopped before the press (`refused`), or that nobody knows whether the press landed (`unclear`); neither when the control was pressed. */
export interface PressOutcome {
  refused?: string
  unclear?: string
}

export class PostPress {
  constructor(
    private readonly mission: MissionPage,
    private readonly form: PostForm
  ) {}

  /**
   * Types, reads back, looks again and presses. With `submission.next` the control is the form's Next, pressed without the point of no return (it
   * publishes nothing), and the typed content is kept for this document once it was read back. With `submission.typed` that was done before, so nothing
   * is typed now and the page is compared with it.
   */
  async typeAndPress(page: BrowserPage, submission: Submission, label: string, lease: SubmitLease): Promise<PressOutcome> {
    const { parts, control } = submission
    const unready = await this.fill(page, submission, lease)
    if (unready) return { refused: unready }
    // The document of the last look below, read before that look so that nothing is read between it and the press.
    const document = await this.mission.documentToken(page)
    // Typed and read back before the form's Next: from here the approved content is in this document's form, and it is never typed again. Kept
    // before the press, so that a Next that fails or is not seen to land still leaves only a step forward and the press that publishes.
    if (submission.next && document) this.form.typedAhead = { token: document, parts: parts.map(({ name, value }) => ({ name, value })) }
    const look = await this.lastLook(page, submission)
    if ('refused' in look) return look

    // The dialog the control sits in is marked, so that the application can see afterwards whether the site still keeps it open (`waitForSending`).
    // A page that refuses the mark is pressed all the same: the other signs of a site that is still sending remain.
    if (!submission.next) await page.read<unknown>(markComposerScript(control)).catch(() => undefined)
    // No wait between this look and the point of no return: whatever ended the mission before it is seen here, and `commit` itself refuses after a seal.
    const over = this.mission.overNow() ?? this.mission.sessionProblem()
    if (over) return { refused: over }
    if (submission.next) return this.pressNext(page, control, label)
    // What the page held before the press: a control of an offer the site lays over the page after it is not among these (see `declineOffer`).
    this.form.beforePress = { token: document, refs: new Set(look.now.elements.map((e) => e.ref)) }
    return this.pressPublish(page, control, label, lease)
  }

  /** Types the parts, points at the control and reads the form back: why it does not hold exactly the approved content, or null. */
  private async fill(page: BrowserPage, { parts, control, typed }: Submission, lease: SubmitLease): Promise<string | null> {
    const typing = await this.typeParts(page, parts, lease)
    if ('refused' in typing) return typing.refused
    return (await this.aimAt(page, control)) ?? (await this.readBack(page, parts, typing.method)) ?? this.form.foreignText(page, typed ?? parts)
  }

  /** Types the parts in their order. `method`: how the page took the text, for the diagnostics. */
  private async typeParts(page: BrowserPage, parts: Part[], lease: SubmitLease): Promise<{ refused: string } | { method: string }> {
    let method = ''
    for (const part of parts) {
      await this.mission.pace()
      // The owner may have pressed Stop, or the mission may have ended, while this waited: nothing more is typed.
      const over = this.mission.overNow()
      if (over) return { refused: over }
      const typed = await page.publishStep({ do: 'type', ref: part.ref, text: part.value }, this.mission.deps.hosts, lease.ticket)
      this.mission.touched()
      if (typed.status !== 'done') {
        if (part.name === 'text') this.form.submitDiag = `type_failed(${typed.status}): ${typed.detail}`
        return { refused: `the ${part.name} could not be typed (${typed.detail}). The form may hold part of it; do not click anything: look again, or open the page again with browser_navigate.` }
      }
      if (part.name === 'text') {
        method = typed.detail
        // Flush onBlur/focusout handlers on contenteditable editors (e.g. Instagram's caption composer) well before
        // pressing Share so React/Redux state syncs and the read-back/counter checks below verify the post-blur state.
        await page.read<boolean>(blurFieldScript(part.ref)).catch(() => false)
      }
      this.mission.deps.say(`Typed the approved ${part.name} into "${this.mission.labelOf(part.ref)}"`)
    }
    return { method }
  }

  /**
   * The pointer goes to the control and rests on it BEFORE the last look, the way a hand does and the owner can watch: the press that follows
   * finds it there and has no glide or rest left, so from the last look to the press nothing is waited for. Nothing is committed yet,
   * so Stop or a takeover during this still ends the mission with nothing pressed, and a control that is gone or keeps moving is refused here,
   * with the ticket still unused. One that something covers is pressed through the page's own event, as any click on it would be.
   */
  private async aimAt(page: BrowserPage, control: string): Promise<string | null> {
    const aimed = await page.pageStep({ do: 'hover', ref: control }, this.mission.deps.hosts)
    this.mission.touched()
    if (aimed.status !== 'done') return `the control could not be pointed at (${aimed.detail}). Nothing was typed again or pressed: look at the page again with browser_snapshot.`
    // The last wait, before the last look: from that look to the press nothing is waited for, so what was seen is what is pressed.
    await this.mission.pace()
    return null
  }

  /** Why the fields do not hold exactly the approved content, or null. */
  private async readBack(page: BrowserPage, parts: Part[], method: string): Promise<string | null> {
    for (const part of parts) {
      const held = await page.read<unknown>(fieldValueScript(part.ref))
      if (!sameContent(held, part.value)) {
        if (part.name === 'topic') this.form.topicProblemSeen = 'the site changed what was typed into its topic field.'
        if (part.name === 'text') this.form.submitDiag = `readback_mismatch method="${method}"`
        return `the ${part.name} field does not hold exactly the approved text (the site may change what is typed into it). Do not fix it by hand: report needs_owner and say what the field does.`
      }
      if (part.name === 'text' && part.value.trim().length > 0) {
        const unregistered = await this.captionProblem(page, part.ref, method)
        if (unregistered) return unregistered
      }
    }
    return null
  }

  /** Why the site did not register the typed text, by its own caption counter or by the placeholder it still shows, or null. */
  private async captionProblem(page: BrowserPage, reference: string, method: string): Promise<string | null> {
    const counter = await page.read<{ counterZero?: boolean; counter?: string | null; placeholderVisible?: boolean; diag?: string } | null>(captionCounterScript(reference)).catch(() => null)
    if (!counter) {
      this.form.submitDiag = `method="${method}" counter=none placeholder=false no-diag`
      return null
    }
    this.form.submitDiag = `method="${method}" counter=${counter.counter ?? 'none'} placeholder=${String(Boolean(counter.placeholderVisible))} ${counter.diag ?? 'no-diag'}`
    if (!counter.counterZero && !counter.placeholderVisible) return null
    const why = counter.counterZero
      ? `the site's caption counter still shows ${counter.counter ?? '0/2,200'}`
      : 'the caption box still shows its empty placeholder ("Add a caption...")'
    return `${why} (${counter.diag ?? 'unknown'}), so the site did not register the typed text. Nothing was submitted; report needs_owner.`
  }

  /** The last look at the page before the press, judged as the first one was. */
  private async lastLook(page: BrowserPage, submission: Submission): Promise<{ refused: string } | { now: PageSnapshot }> {
    const first = await this.mission.observe(page)
    // The page may have changed while the text was typed: what the form asks for is judged once more, before anything is pressed.
    const gap = first ? this.form.gaps(first, submission) : null
    if (gap) return { refused: gap }
    const now = await this.untilEnabled(page, first, submission)
    if (!now) return { refused: 'the page showed nothing usable just before the control was pressed.' }
    // The same checks as before the typing, against this look: a ticket is held, and the control is the one the AI chose. A field's name is
    // not compared again: an editor built on a div has no name of its own and is named by what it holds, which is now the typed text (the
    // read-back has found the text in the field that carries the label).
    const problem = this.form.pageProblem(now, true) ?? this.form.targetProblem(now, submission, true)
    return problem ? { refused: problem } : { now }
  }

  /**
   * The control may turn on a moment after the last field was typed (the page reacts to the input, a picture finishes being read): it is looked at again
   * for a few seconds before it is taken to be off. Nothing is committed yet, and the ticket lives for minutes.
   */
  private async untilEnabled(page: BrowserPage, look: PageSnapshot | null, { parts, control, typed }: Submission): Promise<PageSnapshot | null> {
    const filled = parts.length > 0 || typed !== null
    let now = look
    for (let waited = 0; now && filled && elementIn(now, control)?.disabled === true && waited < CONTROL_ENABLE_MS; waited += 500) {
      await this.mission.deps.sleep(500)
      now = await this.mission.observe(page)
    }
    return now
  }

  /** The press that publishes. Everything that could stop it was looked at by the caller, right before this. */
  private async pressPublish(page: BrowserPage, control: string, label: string, lease: SubmitLease): Promise<PressOutcome> {
    lease.commit()
    // `still`: the pointer already rests on the control (`aimAt`), so the press is where it is, with no scroll, glide or wait after the
    // point of no return; a control that has left the point is not pressed.
    let pressed
    try {
      pressed = await page.publishStep({ do: 'click', ref: control, still: true }, this.mission.deps.hosts, lease.ticket)
    } catch (error) {
      // The session guard answers before any input reaches the page: the press definitely did not happen, so the point of no return is taken back.
      if (error instanceof SessionChangedError) {
        lease.release()
        return { refused: SESSION_MOVED }
      }
      throw error
    }
    this.mission.touched()
    if (this.form.submitDiag) this.form.submitDiag = `${this.form.submitDiag} click="${pressed.detail}"`
    if (pressed.status === 'wrong_host' || pressed.status === 'not_found') {
      // These two are answered before any press reaches the page: nothing was pressed. The point of no return is taken back, and the
      // text stays typed (the page itself tells the next click).
      lease.release()
      return { refused: `the control could not be pressed (${pressed.detail}).` }
    }
    if (pressed.status !== 'done') {
      // `refused` can follow a mouse press that landed (a full-page navigation replaced the document before the step could see it), so
      // it does not say that nothing happened. The point of no return stays, and no second press is possible: the application reads the
      // site afterwards and finds out whether the text is there.
      return { unclear: `The control was pressed, or may have been: the page did not confirm it (${pressed.detail}). It is not known whether anything was submitted. Do not press anything again and do not click: call report_result with what the page shows, and the application will look on the site.` }
    }
    this.mission.deps.say(`Pressed "${label}"`)
    return {}
  }

  /**
   * The press of a form's Next with the approved content typed in it (browser_submit with next_ref). It publishes nothing, so it takes no point of
   * no return and is no step of the ticket; the pointer already rests on it (`aimAt`), so it is pressed where it is.
   */
  private async pressNext(page: BrowserPage, nextRef: string, label: string): Promise<PressOutcome> {
    const after = `The approved content stays typed in the form, and it is not typed again: look at the page with browser_snapshot, press "${label}" with browser_click while it is still there, then call browser_submit with submit_ref only.`
    let pressed
    try {
      pressed = await page.pageStep({ do: 'click', ref: nextRef, still: true }, this.mission.deps.hosts)
    } catch (error) {
      if (error instanceof SessionChangedError) return { refused: SESSION_MOVED }
      throw error
    }
    this.mission.touched()
    if (pressed.status === 'wrong_host' || pressed.status === 'not_found') return { refused: `"${label}" could not be pressed (${pressed.detail}). ${after}` }
    if (pressed.status !== 'done') return { refused: `the page did not confirm the press of "${label}" (${pressed.detail}). ${after}` }
    this.mission.deps.say(`Pressed "${label}"`)
    return {}
  }
}
