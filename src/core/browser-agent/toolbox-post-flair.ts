// browser_flair (post missions): the application chooses the approved flair on the form itself.

import type { BrowserPage } from '../ports'
import type { McpToolResult } from '../mcp/protocol'
import { choosesFromList, findConfirm, findExpander, findFlairOption, flairShown, offeredFlairs, openerProblem } from './flair'
import type { PageSnapshot, SnapshotElement } from './snapshot'
import { BAD_REF, CHANGED, NOTHING_USABLE, REF, elementIn, fail, ok, oneLine } from './toolbox-answers'
import type { MissionPage } from './toolbox-page'
import type { PostForm } from './toolbox-post-form'

/** One choice of the approved flair: the page in hand, the flair, and the control that opens the picker. */
interface FlairChoice {
  page: BrowserPage
  flair: string
  opener: SnapshotElement
}

export class PostFlair {
  constructor(
    private readonly mission: MissionPage,
    private readonly form: PostForm
  ) {}

  /**
   * Chooses the approved flair on the form (post missions): the AI names the control that opens the picker and the application does the rest, with
   * the same real clicks as any step. It opens the picker, finds the option that carries exactly the approved name (showing more of a short list
   * when it has to), chooses it, confirms it, and reads back that the form shows it. Nothing else is chosen, so the one setting of a post the AI may
   * not touch stays the owner's: the flair is the one the owner approved. Refused while a field holds text and once the pictures are in the form
   * (the flair comes first), and on a page that is not the approved destination.
   */
  async choose(reference: string): Promise<McpToolResult> {
    const flair = this.mission.deps.post?.authority.content.flair
    if (!flair) return fail('The approved post has no flair: leave the flair of the form alone.')
    if (!REF.test(reference)) return fail(BAD_REF)
    return this.mission.acting(async (page) => {
      const hands = await this.form.handsOff(page)
      if (hands) return hands
      const first = await this.mission.observe(page)
      if (!first) return fail(NOTHING_USABLE)
      const wrong = this.form.pageProblem(first)
      if (wrong) return fail(wrong)
      if (await this.form.picturesInForm(page)) return fail('The pictures are in the form already, and the flair is chosen before them. Nothing was changed: if the form still shows no flair, report needs_owner.')
      if (flairShown(first.elements, flair)) return ok(`The form shows the approved flair "${oneLine(flair, 60)}" already. Go on.`)
      const named = this.openerIn(first, reference)
      if ('problem' in named) return fail(named.problem)
      const choice = { page, flair, opener: named.opener }
      return choosesFromList(named.opener) ? this.chooseInList(choice) : this.chooseInPicker(choice)
    })
  }

  /** The control the AI named, when it is what the AI was shown and can be what opens the picker. */
  private openerIn(first: PageSnapshot, reference: string): { opener: SnapshotElement } | { problem: string } {
    const opener = elementIn(first, reference)
    const was = elementIn(this.mission.shown, reference)
    if (!opener || !was) return { problem: `${reference} is not on the page you have seen. Look at the page again (browser_snapshot) and use a label from it.` }
    if (opener.role !== was.role || opener.name !== was.name) return { problem: CHANGED(reference) }
    const problem = openerProblem(opener)
    return problem ? { problem } : { opener }
  }

  /** A plain list: the application opens it and picks the option itself. */
  private async chooseInList({ page, flair, opener }: FlairChoice): Promise<McpToolResult> {
    const chose = await this.mission.stepOn(page, { do: 'select', ref: opener.ref, text: flair }, `Chose the approved flair "${oneLine(flair, 60)}" in "${opener.name.trim()}"`, false)
    this.mission.touched()
    return chose.isError ? chose : this.verify(page, flair)
  }

  /** A picker that opens on a click: the option, then the control that applies it. */
  private async chooseInPicker(choice: FlairChoice): Promise<McpToolResult> {
    const { page, flair, opener } = choice
    const opened = await this.click(page, opener.ref, `Opened "${opener.name.trim()}"`)
    if (opened.isError) return opened
    const found = await this.findOption(choice)
    if ('answer' in found) return found.answer
    await this.mission.pace()
    const chose = await this.click(page, found.option.ref, `Chose the approved flair "${oneLine(flair, 60)}"`)
    if (chose.isError) return chose
    const confirmed = await this.mission.lookUntil(page, (snapshot) => findConfirm(snapshot.elements) !== null || flairShown(snapshot.elements, flair))
    if (confirmed && flairShown(confirmed.elements, flair)) return this.verify(page, flair)
    const apply = confirmed ? findConfirm(confirmed.elements) : null
    if (!apply) return notSet(flair, 'the picker has no control to apply the choice.')
    await this.mission.pace()
    const applied = await this.click(page, apply.ref, `Pressed "${apply.name.trim()}" to apply the flair`)
    return applied.isError ? applied : this.verify(page, flair)
  }

  /** The option of the approved flair in the open picker, after the rest of a short list was shown when it has to be; or the answer that ends the call. */
  private async findOption({ page, flair, opener }: FlairChoice): Promise<{ option: { ref: string } } | { answer: McpToolResult }> {
    const optionIn = (snapshot: PageSnapshot) => findFlairOption(snapshot.elements, flair, opener.ref)
    let look = await this.mission.lookUntil(page, (snapshot) => optionIn(snapshot) !== null || findExpander(snapshot.elements) !== null)
    const more = look && !optionIn(look) ? findExpander(look.elements) : null
    if (more) {
      await this.mission.pace()
      const widened = await this.click(page, more.ref, `Opened "${more.name.trim()}"`)
      if (widened.isError) return { answer: widened }
      look = await this.mission.lookUntil(page, (snapshot) => optionIn(snapshot) !== null)
    }
    const option = look ? optionIn(look) : null
    if (option) return { option }
    const offered = look ? offeredFlairs(look.elements) : []
    return { answer: notSet(flair, `the picker does not offer it${offered.length > 0 ? ` (it offers: ${offered.slice(0, 12).join(', ')})` : ''}.`) }
  }

  private async click(page: BrowserPage, ref: string, verb: string): Promise<McpToolResult> {
    const result = await this.mission.stepOn(page, { do: 'click', ref }, verb, false)
    this.mission.touched()
    return result
  }

  /** Reads back that the form shows the flair after the choice. */
  private async verify(page: BrowserPage, flair: string): Promise<McpToolResult> {
    const after = await this.mission.lookUntil(page, (snapshot) => flairShown(snapshot.elements, flair))
    return after && flairShown(after.elements, flair) ? ok(`The application chose the approved flair "${oneLine(flair, 60)}" and the form shows it. Go on.`) : notSet(flair, 'the form does not show it after the choice.')
  }
}

const notSet = (flair: string, why: string): McpToolResult => fail(`The flair "${oneLine(flair, 60)}" was not set: ${why} Nothing was published. Report needs_owner and say what the picker shows.`)
