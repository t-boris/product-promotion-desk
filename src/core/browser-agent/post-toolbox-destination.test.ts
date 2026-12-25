// Where browser_submit publishes: a new post from the community's submit page, a reply in the reply box of the approved comment.

import { describe, expect, it } from 'vitest'
import { POST, REPLY, look, setup, submitPost, submitReply, type Setup } from './post-toolbox-fixture'

describe('browser_submit publishes a new post only from the community\'s submit page', () => {
  const refused = async (t: Setup, why: RegExp) => {
    expect(await submitPost(t)).toMatchObject({ isError: true, text: expect.stringMatching(why) })
    expect(t.authority.leases).toBe(0)
    expect(t.page.steps).toEqual([])
    expect(t.page.posted).toEqual([])
  }

  it.each([
    'https://fake.test/r/test',
    'https://fake.test/r/test/',
    'https://fake.test/r/test/new',
    'https://fake.test/r/test/comments/abc/slug/',
    'https://fake.test/r/test/submit/extra',
    'https://fake.test/r/test/submitted'
  ])('refuses on %s, which is a page of the community and not its submit page', async (url) => {
    const t = setup(POST)
    await look(t)
    t.page.currentUrl = url
    await refused(t, /submit page/)
  })

  it.each([
    'https://fake.test/r/test/submit',
    'https://fake.test/r/test/submit/',
    'https://fake.test/r/Test/submit?selftext=true',
    'https://fake.test/r/test/submit/?type=IMAGE',
    'https://fake.test/r/test/submit#form'
  ])('publishes on %s', async (url) => {
    const t = setup(POST)
    t.page.currentUrl = url
    await look(t)
    expect((await submitPost(t)).isError).toBeUndefined()
    expect(t.page.posted).toHaveLength(1)
  })

  it('refuses when the page moves off the submit page while the application types: the last look decides, before the press', async () => {
    const t = setup(POST)
    await look(t)
    t.page.beforeStep = (step) => {
      if (step.do === 'type' && step.ref === 'e1') t.page.currentUrl = 'https://fake.test/r/test'
    }
    expect(await submitPost(t)).toMatchObject({ isError: true, text: expect.stringMatching(/submit page/) })
    expect(t.page.clicked).toEqual([])
    expect(t.authority.committed).toBe(false)
  })

  it('does not guess where another kind of site keeps its compose page: a destination that is not of the /r/<community> shape keeps the rule of the community prefix', async () => {
    const t = setup({ ...POST, destination: 'https://fake.test/c/general' })
    t.page.currentUrl = 'https://fake.test/c/general/new'
    await look(t)
    expect((await submitPost(t)).isError).toBeUndefined()
  })

  it('does not apply to a reply, which is written on the thread', async () => {
    const t = setup()
    await look(t)
    expect((await submitReply(t)).isError).toBeUndefined()
  })
})

describe('browser_submit: a reply goes only into the reply box of the approved comment', () => {
  const COMMENT = { ...REPLY, destination: 'https://fake.test/r/test/comments/abc/slug/def' }
  const THREAD = { ...REPLY, destination: 'https://fake.test/r/test/comments/abc/slug/' }
  /** A thread as old Reddit lays it out: the box of the thread, and a reply box under each comment that was opened, each in a form of its own. */
  const layout = (t: Setup, boxes: { form: number; parent?: string }[]) => {
    t.page.items = [
      { ref: 'e1', role: 'textarea', name: 'Add a comment', form: boxes[0]?.form, parent: boxes[0]?.parent },
      { ref: 'e4', role: 'button', name: 'Reply', form: boxes[0]?.form, parent: boxes[0]?.parent },
      { ref: 'e5', role: 'link', name: 'reply', parent: 'T1_DEF' },
      ...boxes.slice(1).flatMap((box, index) => [
        { ref: `e${20 + index * 2}`, role: 'textarea', name: 'Add a comment', form: box.form, parent: box.parent },
        { ref: `e${21 + index * 2}`, role: 'button', name: 'Reply', form: box.form, parent: box.parent }
      ])
    ]
  }
  const refused = async (t: Setup, call: Promise<{ isError?: boolean; text: string }>, why: RegExp) => {
    expect(await call).toMatchObject({ isError: true, text: expect.stringMatching(why) })
    expect(t.authority.leases).toBe(0)
    expect(t.page.steps).toEqual([])
    expect(t.page.posted).toEqual([])
  }

  it('publishes into the box that sits under the approved comment', async () => {
    const t = setup(COMMENT)
    layout(t, [{ form: 1, parent: 't1_def' }])
    await look(t)
    expect((await submitReply(t)).isError).toBeUndefined()
  })

  it('refuses the box that sits under another comment, and the box of the thread itself, when the approved reply answers one comment', async () => {
    const other = setup(COMMENT)
    layout(other, [{ form: 1, parent: 't1_zzz' }])
    other.page.items.push({ ref: 'e30', role: 'link', name: 'reply', parent: 't1_def' })
    await look(other)
    await refused(other, submitReply(other), /answers another thing/)

    const top = setup(COMMENT)
    layout(top, [{ form: 1 }, { form: 2, parent: 't1_def' }])
    await look(top)
    await refused(top, submitReply(top), /answers the post/)
    // The box under the approved comment, in the same page, is the one that works.
    expect((await submitReply(top, { text_ref: 'e20', submit_ref: 'e21' })).isError).toBeUndefined()
    expect(top.page.posted).toEqual([{ e20: REPLY.text }])
  })

  it('refuses a text box of one form with the button of the other, though both of them look right alone', async () => {
    const t = setup(COMMENT)
    layout(t, [{ form: 1 }, { form: 2, parent: 't1_def' }])
    await look(t)
    await refused(t, submitReply(t, { text_ref: 'e20', submit_ref: 'e4' }), /not in one form|answers/)
  })

  it('for a reply to the thread itself accepts the box of the thread and refuses a box under a comment', async () => {
    const top = setup(THREAD)
    layout(top, [{ form: 1 }])
    await look(top)
    expect((await submitReply(top)).isError).toBeUndefined()

    const under = setup(THREAD)
    layout(under, [{ form: 1, parent: 't1_zzz' }])
    await look(under)
    await refused(under, submitReply(under), /answers another thing/)

    // A box inside the post itself is, on a post of this account, the post's own edit box: the snapshot cannot tell it from a reply box, so it is refused.
    const post = setup(THREAD)
    layout(post, [{ form: 1, parent: 't3_abc' }])
    await look(post)
    await refused(post, submitReply(post), /inside the post itself \(that can be the post's own edit box\)/)
    // The box of the thread, outside every post and comment, is accepted, also when the post shows an edit control (the thread of an own post).
    const own = setup(THREAD)
    layout(own, [{ form: 1 }])
    own.page.items.push({ ref: 'e40', role: 'link', name: 'edit', parent: 't3_abc' })
    await look(own)
    expect((await submitReply(own)).isError).toBeUndefined()
  })

  it('refuses the box under the approved comment when that comment shows an edit control: the comment is the account\'s own, and the box may be its edit box', async () => {
    for (const edit of ['edit', 'Edit', 'Edit comment', 'Редактировать']) {
      const t = setup(COMMENT)
      layout(t, [{ form: 1, parent: 't1_def' }])
      t.page.items.push({ ref: 'e40', role: 'link', name: edit, parent: 't1_def' })
      await look(t)
      await refused(t, submitReply(t), /has an "edit" control/)
    }
  })

  it('does not take an edit control of another comment, or a word that only has the letters, for the approved comment\'s own', async () => {
    for (const [name, parent] of [['edit', 't1_zzz'], ['edit', 't3_abc'], ['Reddit', 't1_def'], ['Credit', 't1_def'], ['Add a comment', 't1_def']] as const) {
      const t = setup(COMMENT)
      layout(t, [{ form: 1, parent: 't1_def' }])
      t.page.items.push({ ref: 'e40', role: 'link', name, parent })
      await look(t)
      expect((await submitReply(t)).isError, `${name} under ${parent}`).toBeUndefined()
    }
  })

  it('on a page that marks no comments, accepts the only text box, and refuses when there is more than one', async () => {
    const one = setup(COMMENT)
    await look(one)
    expect((await submitReply(one)).isError).toBeUndefined()

    for (const second of ['textarea', 'textbox']) {
      const two = setup(COMMENT)
      two.page.items.push({ ref: 'e30', role: second, name: 'Add a comment' })
      await look(two)
      await refused(two, submitReply(two), /More than one text box/)
    }
  })
})
