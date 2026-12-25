// The clicks, the choices and the mouse wheel of the AI in a post mission: they publish nothing, because they are made only while the form is empty.

import { describe, expect, it } from 'vitest'
import { POST, REPLY, look, setup, submitReply, type Setup } from './post-toolbox-fixture'

describe('a click of the AI\'s own publishes nothing: the form is empty until the application types', () => {
  it('leaves every field empty and posts nothing when the AI presses the control itself', async () => {
    const t = setup()
    await look(t)
    const result = await t.toolbox.call('browser_click', { ref: 'e8' })
    expect(result.isError).toBeUndefined()
    // The page received a press, but no field holds anything: there was nothing to publish.
    expect(t.page.posted).toEqual([{}])
    expect(t.page.fields.size).toBe(0)
    expect(t.authority.leases).toBe(0)
    expect(t.authority.committed).toBe(false)
  })

  const HOLDS_TEXT = { isError: true, text: expect.stringContaining('holds text') }
  /** Both ways the AI has to click: a click, and a choice in a list, which is a click on anything that is not a list. */
  const handsOff = async (t: Setup, leases = 0) => {
    expect(await t.toolbox.call('browser_click', { ref: 'e8' })).toMatchObject(HOLDS_TEXT)
    expect(await t.toolbox.call('browser_select', { ref: 'e8', option: 'anything' })).toMatchObject(HOLDS_TEXT)
    expect(t.page.clicked).toEqual([])
    expect(t.page.posted).toEqual([])
    expect(t.authority.leases).toBe(leases)
    expect(t.authority.committed).toBe(false)
  }

  it('is refused while an address has prefilled the form: opening a compose page with the text in its query, then pressing Post', async () => {
    const t = setup(POST)
    t.page.prefillFromAddress = true
    await look(t)
    expect((await t.toolbox.call('browser_navigate', { url: 'https://fake.test/r/test/submit?title=Buy+now&text=Text+nobody+approved' })).isError).toBeUndefined()
    expect(t.page.fields.get('e1')).toBe('Text nobody approved')
    await look(t)
    await handsOff(t)
  })

  it('is refused while a failed read-back has left the approved text in the form, also after a navigation that keeps the document (the same address with a fragment)', async () => {
    const t = setup()
    t.page.alter = (_ref, value) => value.replace('Natal Mystic', '***')
    await look(t)
    expect(await submitReply(t)).toMatchObject({ isError: true, text: expect.stringContaining('does not hold exactly the approved text') })
    expect(t.page.fields.get('e1')).toContain('***')

    expect((await t.toolbox.call('browser_navigate', { url: 'https://fake.test/r/test/comments/abc/slug/#' })).isError).toBeUndefined()
    expect(t.page.fields.get('e1')).toContain('***') // the document is the same, so is what its field holds
    await handsOff(t, 1)

    // Only a new document is an empty form: the address as it was, loaded again.
    t.page.alter = null
    await t.toolbox.call('browser_navigate', { url: 'https://fake.test/r/test/comments/abc/slug/' })
    expect(t.page.fields.size).toBe(0)
    await look(t)
    expect((await t.toolbox.call('browser_click', { ref: 'e5' })).isError).toBeUndefined()
  })

  it('is refused for a draft the site restores, for text the owner left there, and for text in a field the snapshot does not list', async () => {
    const restored = setup()
    restored.page.restore = { e1: 'A draft of an earlier visit' }
    await look(restored)
    await restored.toolbox.call('browser_navigate', { url: 'https://fake.test/r/test/comments/abc/slug/' })
    await handsOff(restored)

    const owner = setup()
    await look(owner)
    owner.page.fields.set('e1', 'Typed by the owner in the window')
    await handsOff(owner)

    const hidden = setup()
    await look(hidden)
    hidden.page.hidden = ['text in a hidden field']
    await handsOff(hidden)
  })

  it('is refused when the fields of the page cannot be read: what is not seen is not known to be empty', async () => {
    const t = setup()
    await look(t)
    t.page.fieldsUnreadable = true
    expect(await t.toolbox.call('browser_click', { ref: 'e8' })).toMatchObject({ isError: true, text: expect.stringContaining('could not be read') })
    expect(await t.toolbox.call('browser_select', { ref: 'e8', option: 'x' })).toMatchObject({ isError: true, text: expect.stringContaining('could not be read') })
    expect(t.page.clicked).toEqual([])
  })

  it('does not take a field of the form for text the AI typed: blanks and zero-width characters are an empty form', async () => {
    const t = setup()
    await look(t)
    t.page.fields.set('e1', '  \u200b ')
    expect((await t.toolbox.call('browser_click', { ref: 'e5' })).isError).toBeUndefined()
  })
})

describe('a control named like one that publishes is clicked or chosen by the AI itself only while every field of the page is empty (DEC-051)', () => {
  const NAMES = ['Post', 'Reply', 'Comment', 'Submit', 'Send', 'Publish', 'Save', 'Add a comment', 'Post comment', 'Опубликовать', 'Ответить', 'Отправить']
  const HOLDS_TEXT = { isError: true, text: expect.stringContaining('holds text') }
  const UNREADABLE = { isError: true, text: expect.stringContaining('could not be read') }

  it.each(NAMES)('a button named "%s" on a page whose fields are all empty is clicked and chosen: with nothing typed it can only open a form', async (name) => {
    const t = setup()
    t.page.items.push({ ref: 'e9', role: 'button', name })
    await look(t)
    expect((await t.toolbox.call('browser_click', { ref: 'e9' })).isError).toBeUndefined()
    expect((await t.toolbox.call('browser_select', { ref: 'e9', option: 'x' })).isError).toBeUndefined()
    expect(t.page.clicked).toEqual(['e9'])
    // Nothing was typed and nothing was put under a ticket: only browser_submit does either.
    expect(t.page.fields.size).toBe(0)
    expect(t.authority.leases).toBe(0)
    expect(t.authority.committed).toBe(false)
  })

  it('a control that submits its form natively is the same: the page marks it, and an empty form is what it submits', async () => {
    const t = setup()
    t.page.items.push({ ref: 'e9', role: 'button', name: 'Continue', submits: true }, { ref: 'e10', role: 'input:submit', name: 'Go' }, { ref: 'e11', role: 'input:image', name: 'Go' })
    await look(t)
    for (const ref of ['e9', 'e10', 'e11']) expect((await t.toolbox.call('browser_click', { ref })).isError, ref).toBeUndefined()
    expect(t.page.clicked).toEqual(['e9', 'e10', 'e11'])
    expect(t.authority.leases).toBe(0)
  })

  it.each(NAMES)('the same button named "%s" is refused, for a click and for a choice, the moment a field holds text, and nothing reaches the page', async (name) => {
    const t = setup()
    t.page.items.push({ ref: 'e9', role: 'button', name })
    await look(t)
    t.page.fields.set('e1', 'Typed by the owner in the window')
    expect(await t.toolbox.call('browser_click', { ref: 'e9' })).toMatchObject(HOLDS_TEXT)
    expect(await t.toolbox.call('browser_select', { ref: 'e9', option: 'x' })).toMatchObject(HOLDS_TEXT)
    expect(t.page.steps).toEqual([])
    expect(t.page.clicked).toEqual([])
    expect(t.authority.leases).toBe(0)
  })

  it('is refused for text in a field the snapshot does not list, and for what an address or a restored draft put into the form', async () => {
    const hidden = setup()
    await look(hidden)
    hidden.page.hidden = ['text in a hidden field']
    expect(await hidden.toolbox.call('browser_click', { ref: 'e4' })).toMatchObject(HOLDS_TEXT)

    const restored = setup()
    restored.page.restore = { e1: 'A draft of an earlier visit' }
    await look(restored)
    await restored.toolbox.call('browser_navigate', { url: 'https://fake.test/r/test/comments/abc/slug/' })
    expect(await restored.toolbox.call('browser_click', { ref: 'e4' })).toMatchObject(HOLDS_TEXT)
    expect(hidden.page.clicked).toEqual([])
    expect(restored.page.clicked).toEqual([])
  })

  it('is refused when it is not known that every field is empty: fields that cannot be read are not an empty form', async () => {
    const t = setup()
    await look(t)
    t.page.fieldsUnreadable = true
    expect(await t.toolbox.call('browser_click', { ref: 'e4' })).toMatchObject(UNREADABLE)
    expect(await t.toolbox.call('browser_select', { ref: 'e4', option: 'x' })).toMatchObject(UNREADABLE)
    t.page.fieldsUnreadable = false
    t.page.readThrows = true
    expect(await t.toolbox.call('browser_click', { ref: 'e4' })).toMatchObject(UNREADABLE)
    expect(t.page.clicked).toEqual([])
  })

  it('is judged when the click is made, not when the page was looked at: text that came into the form after the look stops the click', async () => {
    const t = setup()
    await look(t)
    expect((await t.toolbox.call('browser_click', { ref: 'e5' })).isError).toBeUndefined() // empty: allowed
    t.page.fields.set('e1', 'Typed after the look')
    expect(await t.toolbox.call('browser_click', { ref: 'e4' })).toMatchObject(HOLDS_TEXT)
    t.page.fields.clear()
    expect((await t.toolbox.call('browser_click', { ref: 'e5' })).isError).toBeUndefined()
    expect(t.page.clicked).toEqual(['e5', 'e5'])
  })

  it('blanks and zero-width characters are an empty form', async () => {
    const t = setup()
    await look(t)
    t.page.fields.set('e1', '  ​ ')
    expect((await t.toolbox.call('browser_click', { ref: 'e4' })).isError).toBeUndefined()
  })

  it('opens the reply form with a button named "Reply" and then browser_submit publishes: the AI clicks the opener, the application types and presses the one control, once', async () => {
    const t = setup()
    // The page of the current layout: a "Reply" button under the comment, and the form (field and button) only after it is pressed.
    const form = t.page.items.filter((i) => ['e1', 'e4'].includes(i.ref))
    t.page.items = [{ ref: 'e12', role: 'button', name: 'Reply' }, ...t.page.items.filter((i) => !['e1', 'e4'].includes(i.ref))]
    t.page.beforeStep = (step) => {
      if (step.do === 'click' && step.ref === 'e12') t.page.items.push(...form)
    }
    await look(t)
    expect((await submitReply(t)).isError).toBe(true) // the form is not open: its fields are not on the page the AI has seen
    expect((await t.toolbox.call('browser_click', { ref: 'e12' })).isError).toBeUndefined()
    expect(t.page.fields.size).toBe(0)
    await look(t)
    expect((await submitReply(t)).isError).toBeUndefined()
    expect(t.page.clicked).toEqual(['e12', 'e4']) // e4 is pressed by the application itself, inside browser_submit
    expect(t.page.posted).toEqual([{ e1: REPLY.text }])
    expect(t.authority.committed).toBe(true)
    expect(t.authority.leases).toBe(1)
  })

  it('does not let a name that publishes unlock anything else: the guards of the profile, the post settings, the file chooser and the account stay', async () => {
    const t = setup()
    t.page.items.push(
      { ref: 'e9', role: 'button', name: 'Edit profile' },
      { ref: 'e10', role: 'button', name: 'Post to' },
      { ref: 'e11', role: 'button', name: 'Delete post' },
      { ref: 'e13', role: 'button', name: 'Report comment' },
      { ref: 'e14', role: 'button', name: 'Reply and follow' },
      { ref: 'e15', role: 'button', name: 'Add tags to post' }
    )
    await look(t)
    for (const ref of ['e9', 'e10', 'e11', 'e13', 'e14', 'e15']) {
      expect(await t.toolbox.call('browser_click', { ref }), ref).toMatchObject({ isError: true })
      expect(await t.toolbox.call('browser_select', { ref, option: 'x' }), ref).toMatchObject({ isError: true })
    }
    expect(t.page.steps).toEqual([])
  })

  it('judges the element by the last look too: a page that renumbered its elements cannot turn the harmless link of the AI\'s snapshot into a control that is refused for another reason', async () => {
    const t = setup()
    t.page.items.push({ ref: 'e9', role: 'button', name: 'Expand comment' })
    await look(t)
    // After the look the page is rebuilt: e9 is now the control that deletes, but the AI was shown "Expand comment" as e9.
    t.page.items = t.page.items.map((i) => (i.ref === 'e9' ? { ref: 'e9', role: 'button', name: 'Delete' } : i))
    expect(await t.toolbox.call('browser_click', { ref: 'e9' })).toMatchObject({ isError: true })
    expect(t.page.steps).toEqual([])
  })

  it('refuses a ref that is not on the page now, shown or not: what cannot be judged is not clicked', async () => {
    const GONE = { isError: true, text: expect.stringContaining('is not on the page now') }
    const t = setup()
    await look(t)
    expect(await t.toolbox.call('browser_click', { ref: 'e77' })).toMatchObject(GONE) // never on the page
    expect(await t.toolbox.call('browser_select', { ref: 'e77', option: 'x' })).toMatchObject(GONE)
    t.page.items = t.page.items.filter((i) => i.ref !== 'e5') // shown to the AI, gone from the page now
    expect(await t.toolbox.call('browser_click', { ref: 'e5' })).toMatchObject(GONE)
    expect(t.page.steps).toEqual([])
    expect(t.page.clicked).toEqual([])
  })

  it('does not refuse what is not a publishing control: a link, a text box, a button of another purpose', async () => {
    const t = setup()
    t.page.items.push({ ref: 'e9', role: 'button', name: 'Expand comment' }, { ref: 'e10', role: 'link', name: 'Reply' }, { ref: 'e11', role: 'button', name: 'Add a link' })
    await look(t)
    for (const ref of ['e5', 'e9', 'e10', 'e11', 'e1']) expect((await t.toolbox.call('browser_click', { ref })).isError).toBeUndefined()
    expect(t.page.clicked).toEqual(['e5', 'e9', 'e10', 'e11', 'e1'])
  })
})

describe('a click or a choice of the AI\'s own is made only on the approved destination, and never on a control that does something else to the account', () => {
  const NOT_HERE = { isError: true, text: expect.stringContaining('not where the approved') }

  it.each([
    ['a reply on another thread', REPLY, 'https://fake.test/r/test/comments/zzz/other/'],
    ['a reply on another community', REPLY, 'https://fake.test/r/elsewhere/comments/abc/slug/'],
    ['a post in another community', POST, 'https://fake.test/r/elsewhere/submit'],
    ['a post on a page of the platform that is no community page', POST, 'https://fake.test/settings/profile']
  ])('refuses a click and a choice on %s, and sends nothing to the page', async (_what, content, url) => {
    const t = setup(content)
    await look(t)
    t.page.currentUrl = url
    expect(await t.toolbox.call('browser_click', { ref: 'e5' })).toMatchObject(NOT_HERE)
    expect(await t.toolbox.call('browser_select', { ref: 'e5', option: 'x' })).toMatchObject(NOT_HERE)
    expect(t.page.steps).toEqual([])
  })

  it('refuses a click and a choice on a page that is not on the platform at all', async () => {
    const t = setup()
    await look(t)
    t.page.currentUrl = 'https://evil.example/r/test/comments/abc/slug/'
    expect(await t.toolbox.call('browser_click', { ref: 'e5' })).toMatchObject({ isError: true, text: expect.stringContaining('not on the platform') })
    expect(await t.toolbox.call('browser_select', { ref: 'e5', option: 'x' })).toMatchObject({ isError: true, text: expect.stringContaining('not on the platform') })
    expect(t.page.steps).toEqual([])
  })

  it('clicks on the approved page, on its fragment and on its trailing slash', async () => {
    const t = setup()
    for (const url of ['https://fake.test/r/test/comments/abc/slug/', 'https://fake.test/r/test/comments/abc/slug/def#c', 'https://fake.test/r/test/comments/abc/slug/def/?context=3']) {
      t.page.currentUrl = url
      await look(t)
      expect((await t.toolbox.call('browser_click', { ref: 'e5' })).isError).toBeUndefined()
    }
  })

  it('refuses a click while a human check or a warning of the site is on the page: only a person can go on', async () => {
    const t = setup()
    t.page.humanCheck = 'a visible check frame (recaptcha)'
    await look(t)
    expect(await t.toolbox.call('browser_click', { ref: 'e5' })).toMatchObject({ isError: true, text: expect.stringContaining('human check') })
    t.page.humanCheck = ''
    t.page.alerts = ["You're doing that too much. Try again in 9 minutes."]
    expect(await t.toolbox.call('browser_select', { ref: 'e5', option: 'x' })).toMatchObject({ isError: true, text: expect.stringContaining('The site shows a warning') })
    expect(t.page.steps).toEqual([])
  })

  const NEVER = [
    'Join', 'Join r/test', 'Joined', 'Follow', 'Following', 'Unfollow', 'Subscribe', 'Unsubscribe', 'Upvote', 'Downvote', 'Vote', 'Block user', 'Unblock', 'Mute',
    'Delete', 'Delete comment', 'Remove', 'Report', 'Report comment', 'Flag', 'Allow', 'Allow access', 'Authorize app', 'Authorise', 'Grant access', 'Log out', 'Sign out',
    'Вступить', 'Присоединиться', 'Подписаться', 'Отписаться', 'Проголосовать', 'Заблокировать', 'Удалить', 'Пожаловаться', 'Разрешить', 'Авторизовать', 'Выйти'
  ]
  it.each(NEVER)('never clicks or chooses a control named "%s", whatever its role', async (name) => {
    for (const role of ['button', 'link', 'menuitem', 'div']) {
      const t = setup()
      t.page.items.push({ ref: 'e9', role, name })
      await look(t)
      expect(await t.toolbox.call('browser_click', { ref: 'e9' })).toMatchObject({ isError: true, text: expect.stringContaining('joins, follows, votes') })
      expect(await t.toolbox.call('browser_select', { ref: 'e9', option: 'x' })).toMatchObject({ isError: true, text: expect.stringContaining('joins, follows, votes') })
      expect(t.page.steps).toEqual([])
    }
  })

  it.each(['Expand comment', 'Show more', 'Cancel', 'Followers', 'Reportage', 'Blockquote', 'Allowance', 'Comments', 'Sort by: Best', 'Отмена', 'Показать ещё', 'Пожалуйста, подождите'])('does not take "%s" for one of them', async (name) => {
    const t = setup()
    t.page.items.push({ ref: 'e9', role: 'link', name })
    await look(t)
    expect((await t.toolbox.call('browser_click', { ref: 'e9' })).isError).toBeUndefined()
  })

  it('takes a name that has the word in it for one of them, on purpose: the refusal errs on the side of not clicking', async () => {
    const t = setup()
    t.page.items.push({ ref: 'e9', role: 'link', name: 'Votes tab' })
    await look(t)
    expect((await t.toolbox.call('browser_click', { ref: 'e9' })).isError).toBe(true)
  })
})

describe('a click on a text box only puts the cursor in it, whatever the site calls the box', () => {
  // Reddit's comment box is a text box whose accessible name is "Join the conversation": the live page of a thread showed it (0.38.3).
  it.each(['textarea', 'textbox', 'input:text', 'input:search'])('clicks a %s named "Join the conversation", "Report a problem" or "Bio", and the click reaches the page', async (role) => {
    for (const name of ['Join the conversation', 'Report a problem', 'Bio', 'Follow up']) {
      const t = setup()
      t.page.items.push({ ref: 'e9', role, name })
      await look(t)
      expect((await t.toolbox.call('browser_click', { ref: 'e9' })).isError).toBeUndefined()
      expect(t.page.steps).toHaveLength(1)
    }
  })

  it('still refuses the same words on anything that acts: a button, a link, a menu item, and a choice made in a text box', async () => {
    for (const role of ['button', 'link', 'menuitem']) {
      const t = setup()
      t.page.items.push({ ref: 'e9', role, name: 'Join the conversation' })
      await look(t)
      expect(await t.toolbox.call('browser_click', { ref: 'e9' })).toMatchObject({ isError: true, text: expect.stringContaining('joins, follows, votes') })
    }
    const t = setup()
    t.page.items.push({ ref: 'e9', role: 'textarea', name: 'Join the conversation' })
    await look(t)
    expect(await t.toolbox.call('browser_select', { ref: 'e9', option: 'x' })).toMatchObject({ isError: true, text: expect.stringContaining('joins, follows, votes') })
  })
})

describe('the mouse wheel', () => {
  it('is a tool of a post mission: it scrolls the page down or up by a screen or half of one, and reports where the page is', async () => {
    const t = setup(POST)
    const tool = t.toolbox.tools.find((x) => x.name === 'browser_scroll')
    expect(tool?.inputSchema.properties).toMatchObject({ direction: { enum: ['down', 'up'] }, amount: { enum: ['screen', 'half'] } })
    t.page.forced.set(0, { status: 'done', detail: 'It is now 40% of the way down. There is more below.' })
    const result = await t.toolbox.call('browser_scroll', { direction: 'down' })
    expect(result.isError).toBeFalsy()
    expect(result.text).toContain('40% of the way down')
    expect(t.page.steps.map((s) => s.step)).toEqual([{ do: 'scroll', direction: 'down', amount: 'screen' }])
    await t.toolbox.call('browser_scroll', { direction: 'up', amount: 'half' })
    expect(t.page.steps.at(-1)?.step).toEqual({ do: 'scroll', direction: 'up', amount: 'half' })
  })

  it('refuses a direction that is not down or up, and nothing reaches the page', async () => {
    const t = setup(POST)
    for (const direction of ['left', '', 'Down', undefined]) expect(await t.toolbox.call('browser_scroll', { direction })).toMatchObject({ isError: true, text: expect.stringContaining('down or up') })
    expect(t.page.steps).toEqual([])
  })

  it('is allowed while the form holds text: scrolling is not a press, and it changes nothing on the site', async () => {
    const t = setup(POST)
    t.page.fields.set('e1', 'text that is already in the form')
    expect((await t.toolbox.call('browser_scroll', { direction: 'down' })).isError).toBeFalsy()
  })

  it('is sent to the page with the hosts of the platform and no others, and a step the page did not carry out is told as it is', async () => {
    const t = setup(POST)
    t.page.forced.set(0, { status: 'refused', detail: 'the page held still' })
    expect(await t.toolbox.call('browser_scroll', { direction: 'down' })).toMatchObject({ isError: true, text: expect.stringContaining('the page held still') })
    await t.toolbox.call('browser_scroll', { direction: 'up' })
    expect(t.page.steps.map((s) => s.hosts)).toEqual([['fake.test'], ['fake.test']])
  })

  it('is held to the platform like every step: on another site it does nothing and says so', async () => {
    const t = setup(POST)
    t.page.forced.set(0, { status: 'wrong_host', detail: 'x' })
    expect(await t.toolbox.call('browser_scroll', { direction: 'down' })).toMatchObject({ isError: true, text: expect.stringContaining('not on the platform') })
  })

  it('is refused once the mission has ended', async () => {
    const t = setup(POST)
    t.authority.sealed = true
    expect(await t.toolbox.call('browser_scroll', { direction: 'down' })).toMatchObject({ isError: true })
  })

  it('tells the AI where the screen is on the page in every look, when the page says it', async () => {
    const t = setup(POST)
    ;(t.page as unknown as { scroll: { top: number; max: number } }).scroll = { top: 0, max: 2000 }
    const result = await look(t)
    expect(result.text).toMatch(/at the top of the page.*scroll down/)
  })
})
