// A comment of the Feed planned for later: the owner's press made ahead of time, and the scheduler that sends exactly those and nothing else.

import { afterEach, describe, expect, it } from 'vitest'
import type { Capability } from '../../shared/types'
import { COMMENT_URL, POST, SITE_WORDS, feedPostIn, findingSendTools, place, presses, restricted, type ScriptedMissions } from './finding-send-fixture'
import { scheduledByOwner, sendWays } from './send-ways'
import { SCHEDULE_MISSED_REASON } from './sending'
import { closeWorld, makeWorld, type World } from './test-fixture'

let world: World
afterEach(async () => {
  await closeWorld(world)
})

const setup = (script?: ScriptedMissions['script'], capabilities?: Capability[]) => {
  world = makeWorld({ mode: 'approval' })
  return feedPostIn(world, script, capabilities)
}

const { send, schedule, inMinutes, inboxReply, approvals, opportunities, actions } = findingSendTools(() => world)

describe('Schedule: the owner\'s press made ahead of time', () => {
  it('approves exactly this text and plans it, and nothing goes out now', async () => {
    const { missions, findingId } = setup()
    const at = inMinutes(60)
    const result = await schedule(findingId, null, '  Houses split the sky.  ', at)
    expect(result).toMatchObject({ state: 'scheduled', at, url: '' })
    expect(missions.requests).toHaveLength(0)
    expect(opportunities()).toMatchObject([{ kind: 'reply', state: 'ready', scheduled_at: at, finding_id: findingId }])
    expect(approvals()).toEqual([{ by: 'user', invalidated: null }])
    const replies = await world.core.router.call('findings.replies', { id: findingId })
    expect(replies.places).toMatchObject([{ position: null, state: 'ready', text: 'Houses split the sky.', scheduledAt: at }])
  })

  it('moves the time when it is pressed again, with one opportunity and one approval', async () => {
    const { findingId } = setup()
    await schedule(findingId, null, 'Words.', inMinutes(60))
    const later = inMinutes(180)
    await schedule(findingId, null, 'Words.', later)
    expect(opportunities()).toMatchObject([{ scheduled_at: later }])
    expect(approvals()).toHaveLength(1)
  })

  it('refuses a time that is not one, has passed, or is more than 30 days away, and makes nothing', async () => {
    const { findingId } = setup()
    await expect(schedule(findingId, null, 'Words.', 'nonsense')).rejects.toMatchObject({ code: 'invalid_input', message: expect.stringMatching(/when/) })
    await expect(schedule(findingId, null, 'Words.', inMinutes(-5))).rejects.toMatchObject({ code: 'invalid_input', message: expect.stringMatching(/passed/) })
    await expect(schedule(findingId, null, 'Words.', inMinutes(31 * 24 * 60))).rejects.toMatchObject({ code: 'invalid_input', message: expect.stringMatching(/30 days/) })
    await expect(schedule(findingId, null, '   ', inMinutes(60))).rejects.toMatchObject({ code: 'invalid_input' })
    expect(opportunities()).toEqual([])
  })

  it('is refused by the same checks as a press of Send: a post the AI has not read, and the same text sent before', async () => {
    const { findingId } = setup()
    world.core.db.prepare("UPDATE findings SET about = '', read_at = NULL WHERE id = ?").run(findingId)
    expect(await schedule(findingId, null, 'Words.', inMinutes(60))).toMatchObject({ state: 'refused', message: expect.stringMatching(/has not read/) })
    world.core.db.prepare("UPDATE findings SET about = 'It asks.', read_at = ? WHERE id = ?").run(world.clock.now().toISOString(), findingId)
    await send(findingId, null, 'Words.')
    expect(await schedule(findingId, place(0), 'Words.', inMinutes(60))).toMatchObject({ state: 'refused', message: expect.stringMatching(/already sent/) })
  })

  it('refuses a reply the site does not allow this account at once, says why, and makes nothing', async () => {
    const { findingId } = setup(presses, restricted())
    const result = await schedule(findingId, null, 'Words.', inMinutes(60))
    expect(result).toMatchObject({ state: 'refused', message: expect.stringContaining(SITE_WORDS) })
    expect(result).not.toHaveProperty('code')
    expect(opportunities()).toEqual([])
    expect(approvals()).toEqual([])
  })

  it('is replaced by Send now: the press goes out and the plan is gone, so the comment does not go out a second time', async () => {
    const { missions, findingId } = setup()
    await schedule(findingId, null, 'Words.', inMinutes(60))
    expect((await send(findingId, null, 'Words.')).state).toBe('unknown')
    expect(opportunities()).toMatchObject([{ state: 'unknown_result', scheduled_at: null }])
    world.clock.advance(2 * 60 * 60_000)
    expect(await world.sending.sendDuePublications()).toBe(0)
    expect(missions.requests).toHaveLength(1)
  })

  it('is taken off the schedule by Cancel: the approval is withdrawn and it is a draft again', async () => {
    const { missions, findingId } = setup()
    const { opportunityId } = await schedule(findingId, null, 'Words.', inMinutes(60))
    await world.core.router.call('findings.unschedule', { opportunityId: opportunityId as string })
    expect(opportunities()).toMatchObject([{ state: 'draft', scheduled_at: null }])
    expect(approvals()[0].invalidated).not.toBeNull()
    const replies = await world.core.router.call('findings.replies', { id: findingId })
    expect(replies.places).toMatchObject([{ state: 'draft', scheduledAt: null }])
    world.clock.advance(2 * 60 * 60_000)
    expect(await world.sending.sendDuePublications()).toBe(0)
    expect(missions.requests).toHaveLength(0)
    // there is nothing left to cancel
    await expect(world.core.router.call('findings.unschedule', { opportunityId: opportunityId as string })).rejects.toMatchObject({ code: 'invalid_state' })
  })

  it('uses the same cancellation for a scheduled Feed reply linked to a paused study (REQ-018)', async () => {
    const { missions, findingId } = setup()
    const { router, services } = world.core
    const productId = world.product.id
    const study = await router.call('research.create', { productId, question: 'How did buyers compare services?' })
    const ref = { productId, studyId: study.id }
    const scheduledAt = inMinutes(60)
    const { opportunityId } = await schedule(findingId, null, 'Which was the first one you tried?', scheduledAt)
    if (!opportunityId) throw new Error('Expected a scheduled reply')
    services.research!.linkPost(ref, opportunityId)
    const paused = await router.call('research.setPaused', { ...ref, paused: true })
    expect(paused.scheduledPosts).toMatchObject([{ opportunityId, scheduledAt }])
    expect(approvals()[0].invalidated).toBeNull()
    const after = await router.call('research.cancelScheduled', { ...ref, opportunityId, scheduledAt })
    expect(after.scheduledPosts).toEqual([])
    expect(approvals()[0].invalidated).not.toBeNull()
    expect(opportunities()).toMatchObject([{ state: 'draft', scheduled_at: null }])
    world.clock.advance(2 * 60 * 60_000)
    expect(await world.sending.sendDuePublications()).toBe(0)
    expect(missions.requests).toHaveLength(0)
  })

  it('does not cancel an item that is not an answer from the Feed', async () => {
    setup()
    const opp = await inboxReply()
    await expect(world.core.router.call('findings.unschedule', { opportunityId: opp.id })).rejects.toMatchObject({ code: 'invalid_state' })
  })
})

describe('The scheduler sends the owner\'s scheduled comments from the Feed, and only those', () => {
  it('sends one when its time comes, through the AI browser, with no press', async () => {
    const { missions, findingId } = setup()
    await schedule(findingId, null, 'Scheduled words.', inMinutes(30))
    expect(await world.sending.sendDuePublications()).toBe(0)
    expect(missions.requests).toHaveLength(0)

    world.clock.advance(31 * 60_000)
    expect(await world.sending.sendDuePublications()).toBe(1)
    expect(missions.requests).toHaveLength(1)
    expect(missions.requests[0].authority.content).toMatchObject({ kind: 'reply', text: 'Scheduled words.', destination: POST })
    // the page cannot be read back: the owner is asked, as for a press of Send
    expect(opportunities()).toMatchObject([{ state: 'unknown_result' }])
    expect(actions()).toEqual([{ state: 'unknown', destination: POST }])
    expect(world.connector.calls.filter((c) => c === 'publish')).toEqual([])
  })

  it('sends it under a comment, at the address of that comment', async () => {
    const { missions, findingId } = setup()
    await schedule(findingId, place(0), 'Thanks.', inMinutes(10))
    world.clock.advance(11 * 60_000)
    expect(await world.sending.sendDuePublications()).toBe(1)
    expect(missions.requests[0].authority.content).toMatchObject({ destination: COMMENT_URL })
  })

  it('does nothing while automation is paused, and sends once it is not', async () => {
    const { missions, findingId } = setup()
    await schedule(findingId, null, 'Words.', inMinutes(10))
    world.clock.advance(11 * 60_000)
    world.core.settings.setRaw('automation.paused', true)
    expect(await world.sending.sendDuePublications()).toBe(0)
    expect(missions.requests).toHaveLength(0)
    world.core.settings.setRaw('automation.paused', false)
    expect(await world.sending.sendDuePublications()).toBe(1)
    expect(missions.requests).toHaveLength(1)
  })

  it('sends nothing later than the owner\'s limit (here one hour): it goes back to review, the plan is gone and the window does not say "scheduled"', async () => {
    const { missions, findingId } = setup()
    world.core.settings.updateApp({ scheduleGraceHours: 1 })
    await schedule(findingId, null, 'Words.', inMinutes(10))
    world.clock.advance(80 * 60_000)
    expect(await world.sending.sendDuePublications()).toBe(0)
    expect(missions.requests).toHaveLength(0)
    expect(opportunities()).toMatchObject([{ state: 'awaiting_approval', reason: SCHEDULE_MISSED_REASON, scheduled_at: null }])
    const replies = await world.core.router.call('findings.replies', { id: findingId })
    expect(replies.places).toMatchObject([{ state: 'awaiting_approval', scheduledAt: null }])
    // and it is not sent behind the owner's back later
    world.clock.advance(60 * 60_000)
    expect(await world.sending.sendDuePublications()).toBe(0)
  })

  it('does not send one whose text was edited after it was planned: the approval is gone', async () => {
    const { missions, findingId } = setup()
    const { opportunityId } = await schedule(findingId, null, 'Planned words.', inMinutes(10))
    await world.core.router.call('opportunities.saveDraft', { id: opportunityId as string, draft: { text: 'Other words.' } })
    world.clock.advance(11 * 60_000)
    expect(await world.sending.sendDuePublications()).toBe(0)
    expect(missions.requests).toHaveLength(0)
  })

  it('never sends one an automatic rule approved, even with a time on it', async () => {
    const { missions, findingId } = setup()
    const { opportunityId } = await schedule(findingId, null, 'Words.', inMinutes(10))
    world.core.db.prepare("UPDATE approvals SET approved_by = 'auto_rule', rule_id = 'r1'").run()
    world.clock.advance(11 * 60_000)
    expect(await world.sending.sendDuePublications()).toBe(0)
    expect(missions.requests).toHaveLength(0)
    // the gate sent it back to the owner instead: a rule's approval is not the owner's press
    expect(world.opportunity(opportunityId as string).state).toBe('awaiting_approval')
  })

  it('takes a reply of the Inbox the owner approved and gave a time, like a post (DEC-053): it goes by the connector when its time comes', async () => {
    setup()
    const opp = await inboxReply()
    world.core.db.prepare('UPDATE opportunities SET scheduled_at = ? WHERE id = ?').run(inMinutes(5), opp.id)
    world.clock.advance(10 * 60_000)
    expect(await world.sending.sendDuePublications()).toBe(1)
    expect(world.connector.calls.filter((c) => c === 'publish')).toEqual(['publish'])
  })

  it('does not take a second attempt at the same place: a result nobody knows blocks the next planned send', async () => {
    const { missions, findingId } = setup()
    await send(findingId, null, 'First.')
    await schedule(findingId, null, 'Second.', inMinutes(10))
    world.clock.advance(11 * 60_000)
    expect(await world.sending.sendDuePublications()).toBe(0)
    expect(missions.requests).toHaveLength(1)
  })
})

describe('the one place that says whether a send nobody presses may drive the browser', () => {
  it('lets the AI browser carry it only when the owner scheduled it and the owner approved it', () => {
    setup()
    const ways = (send: { automatic: boolean; approvedBy: string; scheduled?: boolean }) => sendWays(world.core, send, world.channel).aiBrowser
    expect(ways({ automatic: true, approvedBy: 'user', scheduled: true })).toBe(true)
    // a rule's approval, or a send nobody planned, is still never an unattended drive of the browser
    expect(ways({ automatic: true, approvedBy: 'auto_rule', scheduled: true })).toBe(false)
    expect(ways({ automatic: true, approvedBy: 'user' })).toBe(false)
    expect(ways({ automatic: true, approvedBy: 'user', scheduled: false })).toBe(false)
    // and the owner's own press is what it always was
    expect(ways({ automatic: false, approvedBy: 'user' })).toBe(true)
    expect(ways({ automatic: false, approvedBy: 'auto_rule' })).toBe(false)
  })

  it('counts an item as planned by the owner when it has a time, whether it is an answer from the Feed, a post or a reply (DEC-053)', () => {
    expect(scheduledByOwner({ scheduledAt: '2026-11-21T19:00:00.000Z' })).toBe(true)
    expect(scheduledByOwner({ scheduledAt: null })).toBe(false)
  })
})
