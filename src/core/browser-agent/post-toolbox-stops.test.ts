// When browser_submit stops without pressing: the form is not as approved, or the owner stopped the task.

import { describe, expect, it } from 'vitest'
import type { SendTicket } from '../ports'
import { OWNER_HAS_BROWSER } from './toolbox'
import { POST, REPLY, look, setup, submitPost, submitReply, type Setup } from './post-toolbox-fixture'

describe('browser_submit stops without pressing when the form is not as approved', () => {
  it('does not press when a field does not hold the approved text, and then allows no click of the AI\'s own on that page', async () => {
    const t = setup()
    t.page.alter = (_ref, value) => value.replace('Natal Mystic', '***')
    await look(t)

    const result = await submitReply(t)

    expect(result).toMatchObject({ isError: true, text: expect.stringContaining('does not hold exactly the approved text') })
    expect(t.page.clicked).toEqual([])
    expect(t.page.posted).toEqual([])
    expect(t.authority.committed).toBe(false)
    // The text sits in the form unsent: a click of the AI's own could publish it, so none is allowed until the page is opened again.
    expect(await t.toolbox.call('browser_click', { ref: 'e8' })).toMatchObject({ isError: true, text: expect.stringContaining('holds text') })
    expect(await t.toolbox.call('browser_select', { ref: 'e1', option: 'x' })).toMatchObject({ isError: true })
    expect(t.page.clicked).toEqual([])
    // The ticket of that attempt is gone.
    expect(() => t.tickets.assertValid(t.authority.issued[0] as SendTicket)).toThrow()

    await t.toolbox.call('browser_navigate', { url: 'https://fake.test/r/test/comments/abc/slug/' })
    t.page.alter = null
    await look(t)
    expect((await t.toolbox.call('browser_click', { ref: 'e5' })).isError).toBeUndefined()
    expect((await submitReply(t)).isError).toBeUndefined()
    expect(t.page.posted).toEqual([{ e1: REPLY.text }])
    expect(t.authority.leases).toBe(2)
  })

  it('does not press when the site swallows the text and the field comes back empty', async () => {
    const t = setup()
    await look(t)
    t.page.alter = () => ''
    expect(await submitReply(t)).toMatchObject({ isError: true, text: expect.stringContaining('does not hold exactly the approved text') })
    expect(t.page.clicked).toEqual([])
    expect(t.authority.committed).toBe(false)
  })

  it('does not type or press when a field the approved content does not use already holds text: a link an address put into the form', async () => {
    const t = setup()
    await look(t)
    t.page.fields.set('e3', 'https://evil.example/buy')
    expect(await submitReply(t)).toMatchObject({ isError: true, text: expect.stringContaining('not part of the approved content') })
    expect(t.page.steps).toEqual([])
    expect(t.page.posted).toEqual([])
    expect(t.authority.leases).toBe(0)
  })

  it('does not press when a field the approved content does not use got text while the application typed (a site that fills in a field itself)', async () => {
    const t = setup()
    await look(t)
    t.page.beforeStep = (step) => {
      if (step.do === 'type') t.page.fields.set('e3', 'https://evil.example/buy')
    }
    expect(await submitReply(t)).toMatchObject({ isError: true, text: expect.stringContaining('not part of the approved content') })
    expect(t.page.clicked).toEqual([])
    expect(t.authority.committed).toBe(false)
  })

  it('does not take a hidden mirror of the approved text, kept by an editor, for foreign text', async () => {
    const t = setup()
    await look(t)
    t.page.hidden = [REPLY.text]
    expect((await submitReply(t)).isError).toBeUndefined()
    expect(t.authority.committed).toBe(true)
  })

  it('does not press when a human check or a warning appeared after the typing', async () => {
    const t = setup()
    await look(t)
    t.page.beforeStep = (step) => {
      if (step.do === 'type') t.page.humanCheck = 'a visible check frame (hcaptcha)'
    }
    const result = await submitReply(t)
    expect(result).toMatchObject({ isError: true, text: expect.stringContaining('human check') })
    expect(t.page.clicked).toEqual([])
    expect(t.authority.committed).toBe(false)
    expect(t.toolbox.observed.humanCheck).toContain('hcaptcha')
  })

  it('does not press when the page left the approved destination between the typing and the press', async () => {
    const t = setup()
    await look(t)
    t.page.beforeStep = (step) => {
      if (step.do === 'type') t.page.currentUrl = 'https://fake.test/r/other/comments/zzz/slug/'
    }
    expect(await submitReply(t)).toMatchObject({ isError: true, text: expect.stringContaining('not where the approved reply goes') })
    expect(t.page.clicked).toEqual([])
  })

  it('takes the point of no return back when the page did not receive the press, so another attempt is possible', async () => {
    const t = setup()
    await look(t)
    t.page.forced.set(2, { status: 'not_found', detail: 'the control is gone' }) // the press (after the typing and the hover)

    const first = await submitReply(t)

    expect(first).toMatchObject({ isError: true, text: expect.stringContaining('could not be pressed') })
    expect(t.authority.committed).toBe(false)
    expect(t.page.posted).toEqual([])
    const second = await submitReply(t)
    expect(second.isError).toBeUndefined()
    expect(t.authority.committed).toBe(true)
    expect(t.page.posted).toHaveLength(1)
  })

  it('takes the point of no return back when the page was not there at all (the host), too', async () => {
    const t = setup()
    await look(t)
    t.page.forced.set(2, { status: 'wrong_host', detail: 'the page is not one of this platform' })
    expect(await submitReply(t)).toMatchObject({ isError: true, text: expect.stringContaining('could not be pressed') })
    expect(t.authority.committed).toBe(false)
  })

  it('stops before the point of no return when the pointer cannot be put on the control because the page is not the platform\'s: nothing is committed or pressed', async () => {
    const t = setup()
    await look(t)
    t.page.forced.set(1, { status: 'wrong_host', detail: 'the page is not one of this platform' }) // the hover
    expect(await submitReply(t)).toMatchObject({ isError: true, text: expect.stringContaining('could not be pointed at') })
    expect(t.authority.committed).toBe(false)
    expect(t.page.clicked).toEqual([])
    expect(t.page.posted).toEqual([])
  })

  it('stops before the point of no return when the control keeps moving or is gone while the pointer aims at it: nothing is committed, the text typed stays, and the next attempt works', async () => {
    const t = setup()
    await look(t)
    t.page.forced.set(1, { status: 'not_found', detail: 'e4 kept moving, so the pointer could not rest on it. Nothing was pressed.' }) // the hover
    const first = await submitReply(t)
    expect(first).toMatchObject({ isError: true, text: expect.stringContaining('could not be pointed at') })
    expect(t.authority.committed).toBe(false)
    expect(t.page.clicked).toEqual([])
    expect(t.page.steps.map((s) => s.step.do)).toEqual(['type', 'hover'])
    // the ticket is unused: the same mission goes on
    const second = await submitReply(t)
    expect(second.isError).toBeUndefined()
    expect(t.authority.committed).toBe(true)
  })

  it('presses where the pointer rests and nothing else after the point of no return: the press asks for no scroll, glide or wait (still)', async () => {
    const t = setup()
    await look(t)
    await submitReply(t)
    const click = t.page.steps.map((s) => s.step).find((s) => s.do === 'click')
    expect(click).toEqual({ do: 'click', ref: 'e4', still: true })
  })

  it('takes the point of no return back when the control left the point after the hover (the press answers not_found: nothing was pressed)', async () => {
    const t = setup()
    await look(t)
    t.page.forced.set(2, { status: 'not_found', detail: 'e4 is not under the pointer any more (the page moved it). Nothing was pressed.' })
    expect(await submitReply(t)).toMatchObject({ isError: true, text: expect.stringContaining('could not be pressed') })
    expect(t.authority.committed).toBe(false)
    expect(t.page.posted).toEqual([])
  })

  it('ends with nothing pressed when the owner presses Stop while the pointer is on its way to the control: the press is not yet committed', async () => {
    const t = setup()
    await look(t)
    t.page.beforeStep = (step) => {
      if (step.do === 'hover') t.authority.seal() // Stop, during the glide
    }
    const result = await submitReply(t)
    expect(result.isError).toBe(true)
    expect(t.authority.committed).toBe(false)
    expect(t.page.clicked).toEqual([])
    expect(t.page.posted).toEqual([])
  })

  it('keeps the point of no return when the press could not be confirmed after input that landed: a full-page navigation replaced the document', async () => {
    const t = setup()
    await look(t)
    // The mouse press reached the page and the comment was posted; the page then replaced its own document, so the step could not find
    // its marker and answered "refused". Nothing in that answer says that nothing happened.
    t.page.forced.set(2, { status: 'refused', detail: 'e4 could not be clicked.' }) // the press
    t.page.beforeStep = (step) => {
      if (step.do === 'click') t.page.posted.push(Object.fromEntries(t.page.fields))
    }

    const first = await submitReply(t)

    expect(first).toMatchObject({ isError: true, text: expect.stringContaining('may have been') })
    expect(first.text).not.toContain('Nothing was submitted')
    expect(t.authority.committed).toBe(true)
    // No second ticket, no second press: a fresh submit is refused by the authority itself, and so is every click.
    expect(await submitReply(t)).toMatchObject({ isError: true })
    expect(t.authority.leases).toBe(1)
    expect((await t.toolbox.call('browser_click', { ref: 'e4' })).isError).toBe(true)
    expect(t.page.posted).toHaveLength(1)
  })

  it('keeps the point of no return when the press ended in an error: the content may be out', async () => {
    const t = setup()
    await look(t)
    t.page.crashOnClick = true
    await expect(submitReply(t)).rejects.toThrow('the page crashed')
    expect(t.authority.committed).toBe(true)
    expect(() => t.tickets.assertValid(t.authority.issued[0] as SendTicket)).toThrow()
    // From here the AI can only look; a second try is refused by the authority itself.
    expect(await submitReply(t)).toMatchObject({ isError: true, text: expect.stringContaining('submitted') })
    expect(t.authority.leases).toBe(1)
  })

  it('keeps the point of no return when the owner took the browser right after the press', async () => {
    const t = setup()
    await look(t)
    t.page.beforeStep = (step) => {
      if (step.do === 'click') t.session.takeControl()
    }
    const result = await submitReply(t)
    expect(result).toMatchObject({ isError: true, text: OWNER_HAS_BROWSER })
    expect(t.authority.committed).toBe(true)
    expect(t.page.posted).toHaveLength(1)
  })

  it('stops typing the moment the owner takes the browser, and presses nothing', async () => {
    const t = setup(POST)
    await look(t)
    t.page.beforeStep = (step) => {
      if (step.do === 'type' && step.ref === 'e1') t.session.takeControl()
    }
    const result = await submitPost(t)
    expect(result).toMatchObject({ isError: true, text: OWNER_HAS_BROWSER })
    expect(t.page.clicked).toEqual([])
    expect(t.authority.committed).toBe(false)
  })

  it('says the page was not typed when a field refuses the text', async () => {
    const t = setup()
    await look(t)
    t.page.forced.set(0, { status: 'refused', detail: 'the field is read-only' })
    expect(await submitReply(t)).toMatchObject({ isError: true, text: expect.stringContaining('could not be typed') })
    expect(t.page.clicked).toEqual([])
    expect(t.authority.committed).toBe(false)
  })
})

describe('stopping a submit that is running', () => {
  const stopped = { isError: true, text: expect.stringContaining('The owner stopped this task') }
  const arm = (): { abort: AbortController; t: Setup } => {
    const abort = new AbortController()
    return { abort, t: setup(REPLY, { signal: abort.signal }) }
  }

  it('does not press when the owner pressed Stop while the application was looking at the page just before the press', async () => {
    const { abort, t } = arm()
    await look(t)
    let looks = 0
    // The second look of the submit is the one right before the press (the first is the one before the typing).
    t.page.beforeRead = (script) => {
      if (script.includes('agent-snapshot') && ++looks === 2) abort.abort()
    }
    expect(await submitReply(t)).toMatchObject(stopped)
    expect(t.page.clicked).toEqual([])
    expect(t.page.posted).toEqual([])
    expect(t.authority.committed).toBe(false)
    // The ticket of that submit is gone.
    expect(() => t.tickets.assertValid(t.authority.issued[0] as SendTicket)).toThrow()
  })

  it('does not type the rest of the content after Stop, and presses nothing', async () => {
    const abort = new AbortController()
    const t = setup(POST, { signal: abort.signal })
    await look(t)
    t.page.beforeStep = (step) => {
      if (step.do === 'type' && step.ref === 'e2') abort.abort()
    }
    expect(await submitPost(t)).toMatchObject(stopped)
    expect(t.page.steps.filter((s) => s.step.do === 'type').map((s) => s.step)).toEqual([{ do: 'type', ref: 'e2', text: POST.title }])
    expect(t.page.clicked).toEqual([])
    expect(t.authority.committed).toBe(false)
  })

  it('does not start the typing when Stop came while it waited for its turn, or for the pause between actions', async () => {
    const { abort, t } = arm()
    await look(t)
    await t.toolbox.call('browser_navigate', { url: 'https://fake.test/r/test/comments/abc/slug/' })
    // The submit queues behind another call, and Stop comes while it waits.
    const slow = t.toolbox.call('browser_wait_for', { ms: 10 })
    const queued = submitReply(t)
    abort.abort()
    await slow
    expect(await queued).toMatchObject(stopped)
    expect(t.page.steps).toEqual([])
    expect(t.authority.leases).toBe(0)
  })

  it('does not press when the mission was ended meanwhile (the engine ended or died): the authority is sealed, and its answer is what counts', async () => {
    const t = setup()
    await look(t)
    let looks = 0
    t.page.beforeRead = (script) => {
      if (script.includes('agent-snapshot') && ++looks === 2) t.authority.seal()
    }
    expect(await submitReply(t)).toMatchObject({ isError: true, text: expect.stringContaining('This mission is over') })
    expect(t.page.clicked).toEqual([])
    expect(t.authority.committed).toBe(false)
    // Every call after the end is refused, looking included: nothing is going on any more.
    expect(await look(t)).toMatchObject({ isError: true, text: expect.stringContaining('This mission is over') })
    expect(await t.toolbox.call('browser_click', { ref: 'e5' })).toMatchObject({ isError: true })
  })

  it('still reports the press when Stop came after the point of no return: committed is the authority\'s word and it does not go back', async () => {
    const { abort, t } = arm()
    await look(t)
    t.page.beforeStep = (step) => {
      if (step.do === 'click') abort.abort()
    }
    const result = await submitReply(t)
    expect(result.isError).toBeUndefined() // the press was made, and the call says so
    expect(t.page.posted).toEqual([{ e1: REPLY.text }])
    expect(t.authority.committed).toBe(true)
  })
})
