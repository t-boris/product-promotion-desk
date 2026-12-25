// browser_attach (post missions): all the approved pictures into one file input of the page, in one step, with proof from the page that it took them.

import { stat } from 'node:fs/promises'
import type { BrowserPage } from '../ports'
import type { McpToolResult } from '../mcp/protocol'
import { approvedFileProblem, changesProfile, fileInputProblem, filesHeldScript, isAttachControl, parseHeldFiles, type ApprovedContent } from './post-submit'
import { snapshotSignature, type PageSnapshot, type SnapshotElement } from './snapshot'
import { BAD_REF, CHANGED, GONE, NOTHING_USABLE, NOT_SHOWN, REF, elementIn, fail } from './toolbox-answers'
import type { MissionPage } from './toolbox-page'
import type { PostForm } from './toolbox-post-form'
import { PROFILE_UNTOUCHED } from './toolbox-words'

/** How long a page is given to show that it took the files put into an input: a site shows its preview, its gallery or its next step within a few seconds. */
const FILES_REACTION_MS = 6000

type ApprovedFiles = NonNullable<ApprovedContent['attachments']>

/** What is wrong with the first approved file that is not on disk as it was approved, or null. */
export async function changedFile(files: ApprovedFiles): Promise<string | null> {
  for (const file of files) {
    const problem = await approvedFileProblem(file)
    if (problem) return problem
  }
  return null
}

export class PostAttach {
  constructor(
    private readonly mission: MissionPage,
    private readonly form: PostForm
  ) {}

  /**
   * Puts ALL the approved pictures into a file input of the page, in one step (post missions): a file input holds the files of its last step,
   * so pictures put in one by one would replace one another. The AI names the element by a label and never gives a path. Refused unless the
   * page is the approved destination (the compose page, for a community), the element is a file input that was shown to the AI and is what
   * it was, no form holds text, every file on disk is still the approved one, and the pictures are not in the form already. What the
   * input holds afterwards is read back; an input that was emptied by the site (it has read the files) is taken at its word. Nothing here
   * presses anything that publishes: browser_submit does, and only while the pictures are in the form.
   */
  async attach(reference: string): Promise<McpToolResult> {
    if (!REF.test(reference)) return fail(BAD_REF)
    const files = this.form.content.attachments ?? []
    if (files.length === 0) return fail('There are no approved pictures.')
    return this.mission.acting(async (page) => {
      const target = await this.inputFor(page, reference, files)
      if ('problem' in target) return fail(target.problem)
      const hands = await this.form.handsOff(page)
      if (hands) return hands
      const changed = await changedFile(files)
      if (changed) return fail(`Nothing was attached: ${changed}`)
      const result = await this.putIn(page, reference, files)
      if (result.isError) return result
      const refused = await this.notTaken(page, reference, files, target.now)
      if (refused) return fail(refused)
      this.form.attached = { token: await this.mission.documentToken(page), form: target.input.form }
      return result
    })
  }

  /** The file input the AI named, on the page as it is now, or why the pictures do not go into it. */
  private async inputFor(page: BrowserPage, reference: string, files: ApprovedFiles): Promise<{ input: SnapshotElement; now: PageSnapshot } | { problem: string }> {
    if (await this.form.picturesInForm(page)) return { problem: 'The approved pictures are in the form already: they go in once, all together.' }
    // The step after a Next may show no field at all, so "a field holds text" cannot stop this there: the pictures go in before the text is typed.
    if (await this.form.typedInForm(page)) return { problem: 'The approved text was typed into this form already, and the pictures go in before it: nothing was attached. Call report_result with needs_owner and say that the pictures were not put in first.' }
    const now = await this.mission.observe(page)
    if (!now) return { problem: NOTHING_USABLE }
    const wrong = this.form.pageProblem(now, true)
    if (wrong) return { problem: `Nothing was attached: ${wrong}` }
    const input = elementIn(now, reference)
    if (!input) return { problem: GONE(reference) }
    const problem = this.inputProblem(input, files)
    return problem ? { problem } : { input, now }
  }

  private inputProblem(fresh: SnapshotElement, files: ApprovedFiles): string | null {
    const seen = elementIn(this.mission.shown, fresh.ref)
    if (!seen) return NOT_SHOWN(fresh.ref)
    if (!isAttachControl(fresh) || !isAttachControl(seen)) return `${fresh.ref} is not a file input (it is ${fresh.role}). The pictures go into an element listed as input:file; a button that opens a file chooser is never clicked.`
    if (fresh.name !== seen.name || fresh.role !== seen.role) return CHANGED(fresh.ref)
    // What the input says it takes: a site keeps one input for pictures and another for videos or its gallery, none with a label.
    const unfit = fileInputProblem(fresh, files)
    if (unfit) return `Nothing was attached: ${unfit}`
    // The input of a profile photo is a file input too: the approved pictures never go where the page says it is for the profile.
    return [fresh, seen].some((e) => changesProfile(e.name) || changesProfile(e.near ?? '')) ? PROFILE_UNTOUCHED : null
  }

  private async putIn(page: BrowserPage, reference: string, files: ApprovedFiles): Promise<McpToolResult> {
    const [path = '', ...also] = files.map((f) => f.path)
    const many = files.length === 1 ? 'the approved picture' : `the ${files.length} approved pictures`
    const result = await this.mission.stepOn(page, { do: 'upload', ref: reference, path, ...(also.length > 0 ? { also } : {}) }, `Put ${many} into "${this.mission.labelOf(reference)}"`, true)
    this.mission.touched()
    return result
  }

  /**
   * Why the pictures are not counted as attached, or null. Proof comes from the page. An input that was emptied tells nothing (a site empties the one it
   * read, and one that ignored the files empties it too): the page must show a sign that it took them (a preview, a gallery, the next step). Otherwise the
   * pictures are not in the form, and nothing is counted.
   */
  private async notTaken(page: BrowserPage, reference: string, files: ApprovedFiles, before: PageSnapshot): Promise<string | null> {
    if (!(await this.pageReacted(page, before))) return `Nothing was counted as attached: after the files went into ${reference} nothing on the page changed, so the site did not take them. Look at the page again (browser_snapshot) and try another file input that takes the approved files (read each one's "takes" and where it sits); if none works, call report_result with needs_owner.`
    // What the input holds now. Empty: the site has read the files and cleared it, which is what a wizard does. Anything else must be the approved files.
    const held = parseHeldFiles(await page.read<unknown>(filesHeldScript(reference)).catch(() => null))
    if (held === null || held.length === 0) return null
    const approved = await approvedSizes(files)
    if (approved !== null && sorted(held.map((f) => f.size)) === sorted(approved)) return null
    return `The file input holds ${held.length} file${held.length === 1 ? '' : 's'} now, not the ${files.length} approved. Nothing is counted as attached: call report_result with needs_owner and say what the input does.`
  }

  /** Whether the page shows any change in a few seconds: a page that took files shows them (a preview, a gallery, the next step). A page that cannot be read now is on its way somewhere: it changed. */
  private async pageReacted(page: BrowserPage, before: PageSnapshot): Promise<boolean> {
    const was = snapshotSignature(before)
    for (let waited = 0; waited <= FILES_REACTION_MS; waited += 500) {
      const after = await this.mission.observe(page)
      if (after === null || snapshotSignature(after) !== was) return true
      await this.mission.deps.sleep(500)
    }
    return false
  }
}

const sorted = (sizes: number[]): string => [...sizes].sort((a, b) => a - b).join(',')

/** The sizes in bytes of the approved files as they are on disk now, or null when one cannot be read. */
async function approvedSizes(files: { path: string }[]): Promise<number[] | null> {
  try {
    return await Promise.all(files.map(async (f) => (await stat(f.path)).size))
  } catch {
    return null
  }
}
