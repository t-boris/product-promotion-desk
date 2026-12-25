// DEC-031, the form that takes the approved pictures: which of its file inputs they go into, and a control that stays off until the fields hold text.

import { afterEach, describe, expect, it } from 'vitest'
import type { PageStep, PageStepResult } from '../ports'
import { approvedFile, attach, content, look, pathsOf, removeFilesFolder, setup, type Setup } from './post-attach-fixture'
import type { ApprovedContent } from './post-submit'

afterEach(removeFilesFolder)

describe('which file input of a page takes the pictures: what each says it takes, and what the page shows', () => {
  /** A form with several file inputs and none with a label, like the composers of the sites that take pictures and videos. */
  function crowded(approved: ApprovedContent = content()) {
    const t = setup(approved)
    t.page.items = [
      { ref: 'e1', role: 'input:file', name: '', near: 'post-media-input', accepts: 'image/jpeg,image/png,image/webp,image/gif,video/mp4,video/quicktime', several: true },
      { ref: 'e2', role: 'input:file', name: '', near: 'toolbar-button-video', accepts: 'video/mp4, video/quicktime', several: false },
      { ref: 'e3', role: 'input:file', name: '', near: 'toolbar-button-image', accepts: 'image/jpeg, image/png, image/webp, image/gif', several: true },
      { ref: 'e4', role: 'input:file', name: '', near: 'one-picture', accepts: '.png', several: false },
      { ref: 'e5', role: 'textarea', name: 'Write a caption' },
      { ref: 'e6', role: 'button', name: 'Post' }
    ]
    return t
  }
  const shareHere = (t: Setup) => t.toolbox.call('browser_submit', { text_ref: 'e5', submit_ref: 'e6' })

  it('lists, for each file input, what it takes and where it sits, so the AI can tell them apart', async () => {
    const t = crowded()
    const text = (await look(t)).text
    expect(text).toContain('[e1] input:file "" takes pictures and videos, several files at once in "post-media-input"')
    expect(text).toContain('[e2] input:file "" takes videos, one file at a time in "toolbar-button-video"')
    expect(text).toContain('[e3] input:file "" takes pictures, several files at once in "toolbar-button-image"')
  })

  it('refuses an input that takes videos only, says why, and puts nothing into it', async () => {
    const t = crowded()
    await look(t)
    const result = await attach(t, 'e2')
    expect(result).toMatchObject({ isError: true, text: expect.stringContaining('e2 takes videos, one file at a time') })
    expect(result.text).toContain('first.png, second.png are not of a kind it takes')
    expect(t.page.uploaded).toEqual([])
    expect(await shareHere(t)).toMatchObject({ isError: true, text: expect.stringContaining('not in the form') })
  })

  it('refuses an input that takes one file at a time when several pictures are approved, and one that lists another extension', async () => {
    const t = crowded()
    await look(t)
    expect(await attach(t, 'e4')).toMatchObject({ isError: true, text: expect.stringContaining('takes one file at a time and 2 were approved') })
    const other = crowded(content({ attachments: [approvedFile('first.jpg')] }))
    await look(other)
    expect(await attach(other, 'e4')).toMatchObject({ isError: true, text: expect.stringContaining('e4 takes pictures, one file at a time, and first.jpg is not of a kind it takes') })
    expect(other.page.uploaded).toEqual([])
    const single = crowded(content({ attachments: [approvedFile('first.png'), approvedFile('second.png')] }))
    single.page.items[2] = { ref: 'e3', role: 'input:file', name: '', accepts: 'image/png', several: false }
    await look(single)
    expect(await attach(single, 'e3')).toMatchObject({ isError: true, text: expect.stringContaining('takes one file at a time and 2 were approved') })
    expect(single.page.uploaded).toEqual([])
  })

  it('takes an input that lists the kind by its family or its type, and several files, whatever sits around it', async () => {
    for (const ref of ['e1', 'e3']) {
      const t = crowded()
      await look(t)
      expect((await attach(t, ref)).isError).toBeUndefined()
      expect(t.page.uploaded).toEqual([{ ref, paths: pathsOf(t) }])
    }
  })

  it('refuses a video for an input that takes pictures, and a picture for one that takes videos', async () => {
    const video = crowded(content({ attachments: [approvedFile('video-1.mp4')] }))
    await look(video)
    expect(await attach(video, 'e3')).toMatchObject({ isError: true, text: expect.stringContaining('video-1.mp4 is not of a kind it takes') })
    expect((await attach(video, 'e2')).isError).toBeUndefined()
  })

  it('never refuses on a guess: an input that names no kinds, or does not say whether it takes several files, is tried', async () => {
    const t = setup()
    await look(t)
    expect((await attach(t)).isError).toBeUndefined()
    const unsaid = crowded()
    unsaid.page.items[2] = { ref: 'e3', role: 'input:file', name: '' }
    await look(unsaid)
    expect((await attach(unsaid, 'e3')).isError).toBeUndefined()
  })

  it('does not count the pictures as attached when the page shows no sign that it took them: an input the site ignores, emptied or not, proves nothing', async () => {
    for (const clearsInput of [false, true]) {
      const t = crowded()
      t.page.readsOnly = ['e3']
      t.page.clearsInput = clearsInput
      await look(t)
      const ignored = await attach(t, 'e1')
      expect(ignored).toMatchObject({ isError: true, text: expect.stringContaining('nothing on the page changed') })
      expect(ignored.text).toContain('try another file input')
      expect(await shareHere(t)).toMatchObject({ isError: true, text: expect.stringContaining('not in the form') })
      // another input, the one the site reads, takes them: the first try did not use up the one step
      expect((await attach(t, 'e3')).isError).toBeUndefined()
      expect(t.page.uploaded.map((u) => u.ref)).toEqual(['e1', 'e3'])
      expect((await shareHere(t)).isError).toBeUndefined()
      expect(t.page.clicked).toContain('e6')
    }
  })

  it('gives the page a few seconds to show it, and no more', async () => {
    const t = crowded()
    t.page.readsOnly = []
    await look(t)
    const before = t.page.steps.length
    expect(await attach(t, 'e1')).toMatchObject({ isError: true })
    expect(t.page.steps.length).toBeGreaterThan(before)
  })
})

describe('a form that keeps its control off until its fields hold text (Reddit: the Post button waits for the title)', () => {
  /** The control is off at the first look; the page turns it on `after` looks that follow the typing (0: at once). */
  function offUntilTyped(after = 0, approved: ApprovedContent = content()) {
    const t = setup(approved)
    t.page.items = [
      { ref: 'e1', role: 'input:file', name: '', accepts: 'image/png', several: true },
      { ref: 'e5', role: 'textarea', name: 'Write a caption' },
      { ref: 'e6', role: 'button', name: 'Post', disabled: true }
    ]
    let looks: number | null = null
    const step = t.page.pageStep.bind(t.page)
    t.page.pageStep = async (s: PageStep): Promise<PageStepResult> => {
      const result = await step(s)
      if (s.do === 'type') looks = after
      return result
    }
    const read = t.page.read.bind(t.page)
    t.page.read = async <T,>(script: string): Promise<T> => {
      if (looks !== null && script.includes('agent-snapshot')) {
        if (looks <= 0) t.page.items = t.page.items.map((i) => (i.ref === 'e6' ? { ...i, disabled: false } : i))
        looks -= 1
      }
      return read<T>(script)
    }
    return t
  }
  const submitHere = (t: Setup) => t.toolbox.call('browser_submit', { text_ref: 'e5', submit_ref: 'e6' })

  it('types the approved content into the fields first and presses the control once it is on', async () => {
    const t = offUntilTyped()
    await look(t)
    expect((await attach(t)).isError).toBeUndefined()
    expect((await submitHere(t)).isError).toBeUndefined()
    expect(t.page.fields.get('e5')).toBe('A caption for the picture.')
    expect(t.page.clicked).toEqual(['e6'])
    expect(t.authority.committed).toBe(true)
  })

  it('gives a page that is slow to turn the control on a few seconds, looking again and not pressing meanwhile', async () => {
    const t = offUntilTyped(4)
    await look(t)
    await attach(t)
    expect((await submitHere(t)).isError).toBeUndefined()
    expect(t.page.clicked).toEqual(['e6'])
  })

  it('does not press a control that stays off after the content was typed, and says the content was typed', async () => {
    const t = offUntilTyped(10_000)
    await look(t)
    await attach(t)
    const result = await submitHere(t)
    expect(result).toMatchObject({ isError: true, text: expect.stringContaining('is disabled although the approved content has been typed into the form') })
    expect(t.page.clicked).toEqual([])
    expect(t.authority.committed).toBe(false)
  })

  it('still refuses an off control when there is nothing to type (a post that is only pictures): nothing in the form can turn it on', async () => {
    const t = offUntilTyped(0, content({ text: '' }))
    await look(t)
    await attach(t)
    const result = await t.toolbox.call('browser_submit', { submit_ref: 'e6' })
    expect(result).toMatchObject({ isError: true, text: expect.stringContaining('is disabled') })
    expect(result.text).not.toContain('although')
    expect(t.page.clicked).toEqual([])
  })
})

