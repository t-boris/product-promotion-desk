// What browser_submit refuses before it types anything or asks for a ticket.

import { describe, expect, it } from 'vitest'
import { POST, REPLY, look, setup, submitPost, submitReply, type Setup } from './post-toolbox-fixture'

describe('what is not known about the form is not taken for empty', () => {
  const UNREADABLE = { isError: true, text: expect.stringContaining('could not be read') }

  it('refuses a click and a choice when the script that reads the fields fails, not only when it answers nonsense', async () => {
    const t = setup()
    await look(t)
    t.page.readThrows = true
    expect(await t.toolbox.call('browser_click', { ref: 'e8' })).toMatchObject(UNREADABLE)
    expect(await t.toolbox.call('browser_select', { ref: 'e8', option: 'x' })).toMatchObject(UNREADABLE)
    expect(t.page.clicked).toEqual([])
    expect(t.page.posted).toEqual([])
  })

  it('refuses browser_submit before it asks for a ticket when the fields cannot be read: an unknown form is not an empty one', async () => {
    for (const how of ['fieldsUnreadable', 'readThrows'] as const) {
      const t = setup()
      await look(t)
      t.page[how] = true
      expect(await submitReply(t)).toMatchObject(UNREADABLE)
      expect(t.authority.leases).toBe(0)
      expect(t.page.steps).toEqual([])
      expect(t.page.fields.size).toBe(0)
    }
  })

  it('does not press when the fields can no longer be read after the typing: the form may hold what nobody approved', async () => {
    const t = setup()
    await look(t)
    t.page.beforeRead = (script) => {
      // The read-back of the field has been answered; the next look at the fields fails.
      if (script.includes('ppd-form-text') && t.page.fields.size > 0) t.page.readThrows = true
    }
    const result = await submitReply(t)
    expect(result).toMatchObject({ isError: true, text: expect.stringContaining('could not be read') })
    expect(t.page.clicked).toEqual([])
    expect(t.page.posted).toEqual([])
    expect(t.authority.committed).toBe(false)
  })
})

describe('browser_submit refuses before it asks for a ticket', () => {
  const refused = async (t: Setup, result: Promise<{ isError?: boolean; text: string }>, why: string) => {
    expect(await result).toMatchObject({ isError: true, text: expect.stringContaining(why) })
    expect(t.authority.leases).toBe(0)
    expect(t.page.steps).toEqual([])
    expect(t.page.posted).toEqual([])
  }

  it('without the labels the content needs, with labels it does not need, and with the wrong kind of element', async () => {
    const t = setup(POST)
    await look(t)
    await refused(t, t.toolbox.call('browser_submit', { text_ref: 'e1', link_ref: 'e3', submit_ref: 'e4' }), 'has a title')
    await refused(t, t.toolbox.call('browser_submit', { title_ref: 'e2', link_ref: 'e3', submit_ref: 'e4' }), 'has a text')
    await refused(t, t.toolbox.call('browser_submit', { title_ref: 'e2', text_ref: 'e1', submit_ref: 'e4' }), 'has a link')
    await refused(t, t.toolbox.call('browser_submit', { title_ref: 'e2', text_ref: 'e1', link_ref: 'e3' }), 'labels')
    await refused(t, t.toolbox.call('browser_submit', { title_ref: 'e2', text_ref: 'e4', link_ref: 'e3', submit_ref: 'e4' }), 'different elements')
    await refused(t, t.toolbox.call('browser_submit', { title_ref: 'e2', text_ref: 'e5', link_ref: 'e3', submit_ref: 'e4' }), 'not a field')
    await refused(t, t.toolbox.call('browser_submit', { title_ref: 'e2', text_ref: 'e1; drop', link_ref: 'e3', submit_ref: 'e4' }), 'labels')

    const reply = setup(REPLY)
    await look(reply)
    await refused(reply, reply.toolbox.call('browser_submit', { title_ref: 'e2', text_ref: 'e1', submit_ref: 'e4' }), 'has no title')
  })

  it('for a label the AI has not seen, and for a control that is disabled', async () => {
    const t = setup()
    await refused(t, submitReply(t), 'Look at the page first')
    await look(t)
    await refused(t, submitReply(t, { text_ref: 'e99' }), 'not on the page you have seen')
    await refused(t, submitReply(t, { submit_ref: 'e6' }), 'disabled')
  })

  it('on a page that is not the approved destination, a page outside the platform, a human check and a warning of the site', async () => {
    const t = setup()
    await look(t)
    t.page.currentUrl = 'https://fake.test/r/other/comments/zzz/slug/'
    await refused(t, submitReply(t), 'not where the approved reply goes')
    t.page.currentUrl = 'https://evil.example/r/test/comments/abc/slug/'
    await refused(t, submitReply(t), 'not on the platform')
    t.page.currentUrl = 'https://fake.test/r/test/comments/abc/slug/'
    t.page.humanCheck = 'a visible check frame (recaptcha)'
    await refused(t, submitReply(t), 'human check')
    t.page.humanCheck = ''
    t.page.alerts = ["You're doing that too much. Try again in 9 minutes."]
    await refused(t, submitReply(t), 'warning')
    // What the last look showed: the human check was gone by then (see the next test).
    expect(t.toolbox.observed).toEqual({ humanCheck: null, required: null, topic: null, warning: "You're doing that too much. Try again in 9 minutes." })
  })

  it('reports a human check or a warning only while the last look still shows it: a later failure is not a CAPTCHA once the owner solved it', async () => {
    const t = setup()
    t.page.humanCheck = 'a visible check frame (recaptcha)'
    t.page.alerts = ["You're doing that too much."]
    await look(t)
    expect(t.toolbox.observed).toEqual({ humanCheck: 'a visible check frame (recaptcha)', required: null, topic: null, warning: "You're doing that too much." })

    // The owner solved the check, and the warning went away with the next page.
    t.page.humanCheck = ''
    t.page.alerts = []
    await look(t)
    expect(t.toolbox.observed).toEqual({ humanCheck: null, required: null, topic: null, warning: null })

    // A failure that has nothing to do with them, after that, is classified by what the page shows now.
    t.page.items = t.page.items.filter((i) => i.ref !== 'e4')
    expect((await submitReply(t)).isError).toBe(true)
    expect(t.toolbox.observed).toEqual({ humanCheck: null, required: null, topic: null, warning: null })

    // And one that appears again is seen again.
    t.page.humanCheck = 'a visible check frame (hcaptcha)'
    await look(t)
    expect(t.toolbox.observed.humanCheck).toContain('hcaptcha')
  })

  it('and does not ask for a ticket when the gate refuses the lease: nothing is typed', async () => {
    const t = setup()
    await look(t)
    t.authority.refuse = 'The approval no longer applies.'
    expect(await submitReply(t)).toMatchObject({ isError: true, text: expect.stringContaining('The approval no longer applies.') })
    expect(t.page.steps).toEqual([])
    expect(t.page.fields.size).toBe(0)
    expect(t.authority.committed).toBe(false)
  })
})

describe('browser_submit types only into a text box, presses only a control that can publish, and only what the AI was shown', () => {
  const refusedBeforeTheTicket = async (t: Setup, result: Promise<{ isError?: boolean; text: string }>, why: string | RegExp) => {
    expect(await result).toMatchObject({ isError: true, text: expect.stringMatching(why) })
    expect(t.authority.leases).toBe(0)
    expect(t.page.steps).toEqual([])
    expect(t.page.posted).toEqual([])
  }

  it.each(['div', 'summary', 'tab', 'menuitem', 'combobox', 'select', 'checkbox', 'input:password', 'input:hidden', 'img'])('does not type into an element that is a %s, whichever label the AI gives it', async (role) => {
    const t = setup()
    t.page.items.push({ ref: 'e7', role, name: 'Add a comment' })
    await look(t)
    await refusedBeforeTheTicket(t, submitReply(t, { text_ref: 'e7' }), /not a field/)
  })

  it.each(['textarea', 'textbox', 'input:text', 'input:search', 'input:url', 'input:email'])('types into a %s', async (role) => {
    const t = setup()
    t.page.items = t.page.items.filter((i) => i.ref !== 'e1') // the page's only box is this one
    t.page.items.push({ ref: 'e7', role, name: 'Add a comment' })
    await look(t)
    expect((await submitReply(t, { text_ref: 'e7' })).isError).toBeUndefined()
    expect(t.page.posted).toEqual([{ e7: REPLY.text }])
  })

  it.each([
    ['button', 'Delete comment'],
    ['button', 'Report'],
    ['button', 'Comment as u/someone'],
    ['button', 'Report comment'],
    ['button', ''],
    ['link', 'Cancel'],
    ['link', 'Log out'],
    // A link opens something, it does not submit a form, and a hostile comment can carry one named "Reply".
    ['link', 'Reply'],
    ['link', 'save'],
    ['link', 'Post'],
    ['div', 'Post'],
    ['input:checkbox', 'Post'],
    ['textarea', 'Reply']
  ])('does not press a %s named "%s": it is not a control that publishes', async (role, name) => {
    const t = setup()
    t.page.items.push({ ref: 'e7', role, name })
    await look(t)
    await refusedBeforeTheTicket(t, submitReply(t, { submit_ref: 'e7' }), /not a control that publishes/)
  })

  it.each([
    ['button', 'Comment'],
    ['button', 'Reply'],
    ['button', 'Post'],
    ['button', 'Add a comment'],
    ['button', 'Post comment'],
    ['input:submit', 'Submit'],
    ['input:image', 'Submit'],
    ['input:button', 'Post'],
    ['button', 'Publish'],
    ['button', 'Опубликовать']
  ])('presses a %s named "%s"', async (role, name) => {
    const t = setup()
    t.page.items.push({ ref: 'e7', role, name })
    await look(t)
    expect((await submitReply(t, { submit_ref: 'e7' })).isError).toBeUndefined()
    expect(t.page.clicked).toEqual(['e7'])
  })

  it('refuses a label that is not what the AI was shown when the page was numbered again (a reload by another flow on the same browser)', async () => {
    const renamed = setup()
    await look(renamed)
    renamed.page.items = renamed.page.items.map((i) => (i.ref === 'e4' ? { ...i, name: 'Delete comment' } : i))
    await refusedBeforeTheTicket(renamed, submitReply(renamed), /not what it was when you looked/)

    const otherKind = setup()
    await look(otherKind)
    otherKind.page.items = otherKind.page.items.map((i) => (i.ref === 'e1' ? { ...i, role: 'button', name: 'Reply' } : i))
    await refusedBeforeTheTicket(otherKind, submitReply(otherKind), /not what it was when you looked/)
  })

  it('judges the labels by what the AI saw, not by what the application saw last: a step after its look may have numbered the page again', async () => {
    const t = setup()
    await look(t)
    // The click of the AI is answered with a page that has been numbered again: the application looks at it (`afterStep`), the AI does not.
    t.page.beforeStep = (step) => {
      if (step.do === 'click' && step.ref === 'e5') t.page.items = t.page.items.map((i) => (i.ref === 'e4' ? { ...i, name: 'Delete comment' } : i))
    }
    expect((await t.toolbox.call('browser_click', { ref: 'e5' })).isError).toBeUndefined()
    t.page.beforeStep = null
    expect(await submitReply(t)).toMatchObject({ isError: true, text: expect.stringMatching(/not what it was when you looked/) })
    expect(t.page.steps.map((s) => s.step)).toEqual([{ do: 'click', ref: 'e5' }]) // only the AI's own click: nothing was typed or pressed
    expect(t.authority.leases).toBe(0)
    expect(t.page.posted).toEqual([])
  })

  it('does not press when the control became another one while the application was typing', async () => {
    const t = setup()
    await look(t)
    t.page.beforeStep = (step) => {
      if (step.do === 'type') t.page.items = t.page.items.map((i) => (i.ref === 'e4' ? { ...i, name: 'Delete comment' } : i))
    }
    expect(await submitReply(t)).toMatchObject({ isError: true, text: expect.stringContaining('not what it was when you looked') })
    expect(t.page.clicked).toEqual([])
    expect(t.authority.committed).toBe(false)
  })

  it('does not press when the control was disabled while the application was typing', async () => {
    const t = setup()
    await look(t)
    t.page.beforeStep = (step) => {
      if (step.do === 'type') t.page.items = t.page.items.map((i) => (i.ref === 'e4' ? { ...i, disabled: true } : i))
    }
    expect(await submitReply(t)).toMatchObject({ isError: true, text: expect.stringContaining('is disabled') })
    expect(t.page.clicked).toEqual([])
  })
})

describe('browser_submit: the elements are the ones the AI saw, by role and by name, and they are one form', () => {
  const refusedBeforeTyping = async (t: Setup, result: Promise<{ isError?: boolean; text: string }>, why: RegExp) => {
    expect(await result).toMatchObject({ isError: true, text: expect.stringMatching(why) })
    expect(t.authority.leases).toBe(0)
    expect(t.page.steps).toEqual([])
    expect(t.page.posted).toEqual([])
  }

  it('refuses a field that has the role of what the AI saw and another name: after a reload, e1 can be another text box', async () => {
    const t = setup()
    await look(t)
    t.page.items = t.page.items.map((i) => (i.ref === 'e1' ? { ...i, name: 'Message the moderators' } : i))
    await refusedBeforeTyping(t, submitReply(t), /not what it was when you looked/)
  })

  it('refuses a title and a link field with another name too', async () => {
    const t = setup(POST)
    await look(t)
    t.page.items = t.page.items.map((i) => (i.ref === 'e3' ? { ...i, name: 'Search' } : i))
    await refusedBeforeTyping(t, submitPost(t), /e3 is not what it was/)
  })

  it('does not hold the name of a field against it after the typing: an editor built on a div is named by what it holds', async () => {
    const t = setup()
    t.page.items = t.page.items.map((i) => (i.ref === 'e1' ? { ref: 'e1', role: 'textbox', name: '' } : i))
    await look(t)
    t.page.beforeStep = (step) => {
      if (step.do === 'type' && step.ref === 'e1') t.page.items = t.page.items.map((i) => (i.ref === 'e1' ? { ...i, name: step.text } : i))
    }
    expect((await submitReply(t)).isError).toBeUndefined()
    expect(t.page.posted).toEqual([{ e1: REPLY.text }])
  })

  it('refuses a control that belongs to another form than the fields', async () => {
    const t = setup(POST)
    t.page.items = t.page.items.map((i) => (['e1', 'e2', 'e3'].includes(i.ref) ? { ...i, form: 1 } : i.ref === 'e4' ? { ...i, form: 2 } : i))
    await look(t)
    await refusedBeforeTyping(t, submitPost(t), /not in one form/)
  })

  it('refuses a control that is in no form when the fields are in one, and a field that is in no form when the control is in one', async () => {
    const a = setup()
    a.page.items = a.page.items.map((i) => (i.ref === 'e1' ? { ...i, form: 1 } : i))
    await look(a)
    await refusedBeforeTyping(a, submitReply(a), /not in one form/)
    const b = setup()
    b.page.items = b.page.items.map((i) => (i.ref === 'e4' ? { ...i, form: 1 } : i))
    await look(b)
    await refusedBeforeTyping(b, submitReply(b), /not in one form/)
  })

  it('publishes when the fields and the control are one form, and when the page marks no forms at all', async () => {
    const a = setup(POST)
    a.page.items = a.page.items.map((i) => (['e1', 'e2', 'e3', 'e4'].includes(i.ref) ? { ...i, form: 1 } : { ...i, form: 2 }))
    await look(a)
    expect((await submitPost(a)).isError).toBeUndefined()
    const b = setup()
    await look(b)
    expect((await submitReply(b)).isError).toBeUndefined()
  })
})

describe('a line break is typed only into a field that holds several lines', () => {
  const refusedBeforeTyping = async (t: Setup, result: Promise<{ isError?: boolean; text: string }>) => {
    expect(await result).toMatchObject({ isError: true, text: expect.stringContaining('line break') })
    expect(t.authority.leases).toBe(0)
    expect(t.page.steps).toEqual([])
    expect(t.page.posted).toEqual([])
  }

  it.each(['\n', '\r\n', '\u2028', 'a\nb'])('refuses a title with %j, which a single-line field takes for Enter', async (breaks) => {
    const t = setup({ ...POST, title: `Why I built${breaks}a chart app` })
    await look(t)
    await refusedBeforeTyping(t, submitPost(t))
  })

  it('refuses a link with a line break, and a text that goes into a single-line field', async () => {
    const t = setup({ ...POST, link: 'https://natal.example/\nhttps://other.example/' })
    await look(t)
    await refusedBeforeTyping(t, submitPost(t))
    const reply = setup({ ...REPLY, text: 'First line.\nSecond line. I work on Natal Mystic.' })
    reply.page.items = reply.page.items.map((i) => (i.ref === 'e1' ? { ...i, role: 'input:text' } : i))
    await look(reply)
    await refusedBeforeTyping(reply, submitReply(reply))
  })

  it('types a text with line breaks into a text area and into an editor built on a div', async () => {
    for (const role of ['textarea', 'textbox']) {
      const t = setup(POST)
      t.page.items = t.page.items.map((i) => (i.ref === 'e1' ? { ...i, role } : i))
      await look(t)
      expect((await submitPost(t)).isError).toBeUndefined()
      expect(t.page.posted[0]?.e1).toContain('\n')
    }
  })
})
