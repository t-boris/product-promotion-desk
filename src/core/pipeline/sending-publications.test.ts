// Standalone publications: approved, planned, edited, deleted and sent when they are due.

import { afterEach, describe, expect, it } from 'vitest'
import { sendingHelpers } from './sending-fixture'
import { makeWorld, closeWorld, type World } from './test-fixture'

let world: World
afterEach(async () => {
  await closeWorld(world)
})

const { sending, publishCalls, sendBlocked } = sendingHelpers(() => world)

describe('standalone publications (REQ-003 criterion 5)', () => {
  it('are sent only after the owner approved them, through the same gate, as posts to the channel', async () => {
    world = makeWorld({ mode: 'auto', settings: { autoCategories: ['thanks', 'faq'] } })
    const { opportunity } = await world.core.router.call('publications.create', { channelId: world.channel.id, draft: { title: 'Hello world', text: 'Our first post. I work on this product.', link: 'https://natalmystic.com' } })
    expect((await sendBlocked(opportunity)).code).toBe('not_ready')

    await world.core.router.call('opportunities.approve', { id: opportunity.id })
    const action = await sending().send(opportunity.id)

    expect(action.state).toBe('confirmed')
    expect(action.authorizationBasis).toMatch(/^user approval /)
    const request = world.connector.published[0].request
    expect(request.kind).toBe('post')
    expect(request.destination).toBe(world.channel.url)
    expect(request.title).toBe('Hello world')
    expect(request.link).toBe('https://natalmystic.com')
  })

  /** A publication approved BEFORE its planned time, as the scheduler expects. */
  const scheduledAndApproved = async (title: string, minutesAhead: number) => {
    const { opportunity } = await world.core.router.call('publications.create', { channelId: world.channel.id, draft: { title, text: `${title} body` } })
    await world.core.router.call('publications.schedule', { id: opportunity.id, at: new Date(world.clock.now().getTime() + minutesAhead * 60_000).toISOString() })
    await world.core.router.call('opportunities.approve', { id: opportunity.id })
    return opportunity
  }

  it('sendDuePublications sends approved, due publications and nothing else', async () => {
    world = makeWorld()
    const due = await scheduledAndApproved('due', 5)
    const future = await scheduledAndApproved('future', 120)
    const create = async (title: string) => (await world.core.router.call('publications.create', { channelId: world.channel.id, draft: { title, text: `${title} body` } })).opportunity
    const unapproved = await create('unapproved')
    await world.core.router.call('publications.schedule', { id: unapproved.id, at: new Date(world.clock.now().getTime() + 5 * 60_000).toISOString() })
    const unscheduled = await create('unscheduled')
    await world.core.router.call('opportunities.approve', { id: unscheduled.id })

    world.clock.advance(10 * 60_000)
    expect(await sending().sendDuePublications()).toBe(1)

    expect(world.connector.published.map((p) => p.request.title)).toEqual(['due'])
    expect(world.opportunity(due.id).state).toBe('confirmed')
    expect(world.opportunity(future.id).state).toBe('ready')
    expect(world.opportunity(unapproved.id).state).toBe('draft')

    world.clock.advance(2 * 3_600_000)
    expect(await sending().sendDuePublications()).toBe(1)
    expect(world.connector.published.map((p) => p.request.title)).toEqual(['due', 'future'])
  })

  it('sendDuePublications does nothing while automation is paused, and counts only real attempts', async () => {
    world = makeWorld({ settings: { limits: { perHour: 1, perDay: 5 } } })
    await scheduledAndApproved('one', 5)
    await scheduledAndApproved('two', 5)
    world.clock.advance(10 * 60_000)

    world.core.settings.setRaw('automation.paused', true)
    expect(await sending().sendDuePublications()).toBe(0)
    expect(publishCalls()).toBe(0)

    world.core.settings.setRaw('automation.paused', false)
    expect(await sending().sendDuePublications()).toBe(1) // the second one is held back by the hourly limit
    expect(publishCalls()).toBe(1)
  })

  it('a post that is approved and scheduled can still be edited: the approval is withdrawn, nothing goes out at the planned time, and the new text is what is sent once it is approved again', async () => {
    world = makeWorld()
    const post = await scheduledAndApproved('first', 5)
    const edited = await world.core.router.call('opportunities.saveDraft', { id: post.id, draft: { title: 'second', text: 'second body' } })
    expect(edited.opportunity.state).toBe('draft')
    expect(edited.opportunity.reason).toMatch(/approval no longer applies/)
    expect(edited.opportunity.scheduledAt).not.toBeNull()
    expect(edited.approval).toBeNull()

    world.clock.advance(10 * 60_000)
    expect(await sending().sendDuePublications()).toBe(0)
    expect(publishCalls()).toBe(0)

    await world.core.router.call('opportunities.approve', { id: post.id })
    // the planned time passed while it waited for the owner: it is the owner's press that sends it now
    expect((await sending().send(post.id)).state).toBe('confirmed')
    expect(world.connector.published.map((p) => p.request.title)).toEqual(['second'])
  })

  it('a post that is approved and scheduled can be deleted: it is never sent, and its approval is gone', async () => {
    world = makeWorld()
    const keep = await scheduledAndApproved('keep', 5)
    const gone = await scheduledAndApproved('gone', 5)
    const card = await world.core.router.call('opportunities.reject', { id: gone.id })
    expect(card.opportunity.state).toBe('cancelled')
    expect(card.approval).toBeNull()

    world.clock.advance(10 * 60_000)
    expect(await sending().sendDuePublications()).toBe(1)
    expect(world.connector.published.map((p) => p.request.title)).toEqual(['keep'])
    expect(world.opportunity(keep.id).state).toBe('confirmed')
    await expect(sending().send(gone.id)).rejects.toBeDefined()
    // deleted is deleted: no edit, no deferral and no approval brings it back
    await expect(world.core.router.call('opportunities.saveDraft', { id: gone.id, draft: { title: 'again', text: 'again' } })).rejects.toMatchObject({ code: 'invalid_state' })
    await expect(world.core.router.call('opportunities.defer', { id: gone.id })).rejects.toMatchObject({ code: 'invalid_state' })
    await expect(world.core.router.call('opportunities.approve', { id: gone.id })).rejects.toMatchObject({ code: 'invalid_state' })
    expect(world.opportunity(gone.id).state).toBe('cancelled')
  })

  it('does not send a publication later than the owner\'s limit past its planned time (here one hour); it returns to review', async () => {
    world = makeWorld()
    world.core.settings.updateApp({ scheduleGraceHours: 1 })
    const late = await scheduledAndApproved('late', 5)
    const barelyOk = await scheduledAndApproved('barely ok', 10)

    // The app was not running: now it is 61 minutes after 'late' and 56 after 'barely ok'.
    world.clock.advance(66 * 60_000)
    expect(await sending().sendDuePublications()).toBe(1)

    expect(world.connector.published.map((p) => p.request.title)).toEqual(['barely ok'])
    const after = world.opportunity(late.id)
    expect(after.state).toBe('draft')
    expect(after.reason).toBe('The scheduled time passed while the app was not running; confirm to send')
    expect(world.card(late.id).approval).toBeNull()
    expect(world.opportunity(barelyOk.id).state).toBe('confirmed')

    // Nothing happens again for it: it waits for the owner, who confirms by approving and pressing Send.
    expect(await sending().sendDuePublications()).toBe(0)
    await world.core.router.call('opportunities.approve', { id: late.id })
    expect(await sending().sendDuePublications()).toBe(0)
    expect(publishCalls()).toBe(1)
    expect((await sending().send(late.id)).state).toBe('confirmed')
  })

  it('sends a publication that is hours late while it is within the default limit of six hours, and refuses a limit that is not 1 to 48 whole hours', async () => {
    world = makeWorld()
    const fiveHours = await scheduledAndApproved('five hours late', 5)
    world.clock.advance(5 * 60 * 60_000)
    expect(await sending().sendDuePublications()).toBe(1)
    expect(world.opportunity(fiveHours.id).state).toBe('confirmed')

    const sevenHours = await scheduledAndApproved('seven hours late', 5)
    world.clock.advance(7 * 60 * 60_000)
    expect(await sending().sendDuePublications()).toBe(0)
    expect(world.opportunity(sevenHours.id).state).toBe('draft')

    for (const scheduleGraceHours of [0, 49, 2.5, '6']) {
      await expect(world.core.router.call('app.settings.update', { scheduleGraceHours: scheduleGraceHours as number })).rejects.toMatchObject({ code: 'invalid_input' })
    }
    expect((await world.core.router.call('app.settings.update', { scheduleGraceHours: 12 })).scheduleGraceHours).toBe(12)
  })

  it('says what the schedule waits for: the times of approved items only, and whether something is being sent (DEC-054)', async () => {
    world = makeWorld()
    expect(sending().awaited()).toEqual({ dueTimes: [], sending: false })
    const approved = await scheduledAndApproved('approved', 30)
    const { opportunity } = await world.core.router.call('publications.create', { channelId: world.channel.id, draft: { title: 'not approved', text: 'body' } })
    await world.core.router.call('publications.schedule', { id: opportunity.id, at: new Date(world.clock.now().getTime() + 10 * 60_000).toISOString() })
    expect(sending().awaited()).toEqual({ dueTimes: [world.opportunity(approved.id).scheduledAt], sending: false })
    world.core.db.prepare("UPDATE opportunities SET state = 'sending' WHERE id = ?").run(opportunity.id)
    expect(sending().awaited().sending).toBe(true)

    for (const patch of [{ startAtLogin: 'yes' }, { keepAwake: 1 }]) await expect(world.core.router.call('app.settings.update', patch as never)).rejects.toMatchObject({ code: 'invalid_input' })
    expect(await world.core.router.call('app.settings.update', { startAtLogin: true, keepAwake: false })).toMatchObject({ startAtLogin: true, keepAwake: false })
  })

  it('puts a publication on the channel\'s next free posting time, one item per time, and says when the channel has none', async () => {
    world = makeWorld()
    const create = async (title: string) => (await world.core.router.call('publications.create', { channelId: world.channel.id, draft: { title, text: `${title} body` } })).opportunity
    const first = await create('first')
    await expect(world.core.router.call('publications.enqueue', { id: first.id })).rejects.toMatchObject({ code: 'invalid_state', message: expect.stringMatching(/no posting times yet/) })

    // every day at 10:00 and 18:00, local time
    const postingSlots = [0, 1, 2, 3, 4, 5, 6].flatMap((weekday) => [{ weekday, minute: 600 }, { weekday, minute: 1080 }])
    await world.core.router.call('channels.updateSettings', { channelId: world.channel.id, settings: { postingSlots } })
    const now = world.clock.now()
    const local = (iso: string | null) => new Date(iso as string)
    const a = (await world.core.router.call('publications.enqueue', { id: first.id })).opportunity
    const b = (await world.core.router.call('publications.enqueue', { id: (await create('second')).id })).opportunity
    expect(local(a.scheduledAt).getTime()).toBeGreaterThan(now.getTime())
    expect([600, 1080]).toContain(local(a.scheduledAt).getHours() * 60 + local(a.scheduledAt).getMinutes())
    expect(local(b.scheduledAt).getTime()).toBeGreaterThan(local(a.scheduledAt).getTime())
    expect(local(b.scheduledAt).getTime() - local(a.scheduledAt).getTime()).toBeLessThanOrEqual(16 * 60 * 60_000 + 60 * 60_000)
    // asking again for the same item keeps it where the next free time is: its own time does not count as taken
    expect((await world.core.router.call('publications.enqueue', { id: first.id })).opportunity.scheduledAt).toBe(a.scheduledAt)
    // a cancelled item gives its time back
    await world.core.router.call('opportunities.reject', { id: first.id })
    expect((await world.core.router.call('publications.enqueue', { id: (await create('third')).id })).opportunity.scheduledAt).toBe(a.scheduledAt)
  })

  it('approving a publication whose planned time has already passed does not publish it by itself', async () => {
    world = makeWorld()
    const { opportunity } = await world.core.router.call('publications.create', { channelId: world.channel.id, draft: { title: 'Past', text: 'Body' } })
    await world.core.router.call('publications.schedule', { id: opportunity.id, at: new Date(world.clock.now().getTime() - 5 * 60_000).toISOString() })

    const card = await world.core.router.call('opportunities.approve', { id: opportunity.id })
    expect(card.opportunity.state).toBe('ready')
    expect(card.opportunity.reason).toMatch(/already passed; press Send/)

    expect(await sending().sendDuePublications()).toBe(0)
    world.clock.advance(5 * 60_000)
    expect(await sending().sendDuePublications()).toBe(0)
    expect(publishCalls()).toBe(0)

    // The owner pressing Send is what publishes it.
    expect((await world.core.router.call('opportunities.send', { id: opportunity.id })).opportunity.state).toBe('confirmed')
    expect(publishCalls()).toBe(1)
  })
})
