// DEC-032, DEC-093: the versions of one post are approved, sent and scheduled as a group, each by its own approval and its own send.

import { afterEach, describe, expect, it } from 'vitest'
import type { PostGroupCard } from '../../shared/types'
import { call, MASTER, published, seenOf, setup, world } from './post-groups-fixture'
import { closeWorld } from './test-fixture'

afterEach(async () => {
  await closeWorld(world)
})

describe('one approval for the group, after reading every version', () => {
  it('approves each version by its own approval, bound to its own account and destination, and sends nothing', async () => {
    const { channels, flow } = setup(['reddit', 'x'])
    const card = await flow.create(world.product.id, channels.map((c) => c.id), MASTER)
    const out = await flow.approve(card.group.id, seenOf(card))
    expect(out.results.map((r) => r.status)).toEqual(['done', 'done'])
    const approvals = out.card.versions.map((v) => v.card.approval)
    expect(approvals.every((a) => a !== null && a.approvedBy === 'user')).toBe(true)
    expect(new Set(approvals.map((a) => a?.contentHash)).size).toBe(2) // each bound to its own account and destination
    expect(approvals.map((a) => a?.accountId)).toEqual(channels.map((c) => c.accountId))
    expect(out.card.versions.map((v) => v.card.opportunity.state)).toEqual(['ready', 'ready'])
    expect(published()).toBe(0)
  })

  it('names a version that cannot be approved, with its reason, leaves it out, and approves the rest', async () => {
    const { channels, flow } = setup()
    const card = await flow.create(world.product.id, channels.map((c) => c.id), MASTER) // Pinterest needs a picture
    const out = await flow.approve(card.group.id, seenOf(card))
    expect(out.results.map((r) => r.status)).toEqual(['done', 'done', 'skipped'])
    expect(out.results[2]?.reason).toMatch(/picture/i)
    expect(out.card.versions[2]?.card.approval).toBeNull()
    expect(out.card.versions.slice(0, 2).every((v) => v.card.approval !== null)).toBe(true)
  })

  it('approves only the draft the owner was shown: a version that changed since is left for them to read again', async () => {
    const { channels, flow } = setup(['reddit', 'x'])
    const card = await flow.create(world.product.id, channels.map((c) => c.id), MASTER)
    const seen = seenOf(card)
    await call('opportunities.saveDraft', { id: card.versions[1]!.card.opportunity.id, draft: { text: 'Changed after you looked.', markup: 'markdown' } })
    const out = await flow.approve(card.group.id, seen)
    expect(out.results.map((r) => r.status)).toEqual(['done', 'skipped'])
    expect(out.results[1]?.reason).toMatch(/changed after you looked/)
    expect(out.card.versions[1]?.card.approval).toBeNull()
    const none = await flow.approve(card.group.id, {})
    expect(none.results.every((r) => r.status === 'skipped')).toBe(true)
  })

  it('refuses a malformed list of what was shown, and says a version it was not shown is not shown', async () => {
    const { channels, flow } = setup(['reddit', 'x'])
    const card = await flow.create(world.product.id, channels.map((c) => c.id), MASTER)
    await expect(flow.approve(card.group.id, null as never)).rejects.toMatchObject({ code: 'invalid_input' })
    await expect(flow.approve(card.group.id, [] as never)).rejects.toMatchObject({ code: 'invalid_input' })
    const [first] = card.versions
    const out = await flow.approve(card.group.id, { [first!.card.opportunity.id]: first!.card.draft!.id, 'foreign-id': 'x' })
    expect(out.results.map((r) => r.status)).toEqual(['done', 'skipped'])
    expect(out.results[1]?.reason).toMatch(/not shown to you/)
  })

  it('does not approve while the AI is adapting, nor while the group is being sent', async () => {
    const { channels, flow, helper } = setup(['reddit', 'x'])
    const card = await flow.create(world.product.id, channels.map((c) => c.id), MASTER)
    let pressed: Promise<unknown> | null = null
    helper.during = async () => {
      pressed ??= flow.approve(card.group.id, seenOf(card)).catch((error: unknown) => error)
      expect(await pressed).toMatchObject({ code: 'busy' })
    }
    await flow.adapt(card.group.id, undefined, false)
    expect(flow.get(card.group.id).versions.every((v) => v.card.approval === null)).toBe(true)
  })

  it('does not touch a version that was sent already, and editing one version cancels only its own approval', async () => {
    const { channels, flow } = setup(['reddit', 'x'])
    const card = await flow.create(world.product.id, channels.map((c) => c.id), MASTER)
    await flow.approve(card.group.id, seenOf(card))
    await call('opportunities.saveDraft', { id: card.versions[1]!.card.opportunity.id, draft: { text: 'Edited.', markup: 'markdown' } })
    const after = flow.get(card.group.id)
    expect(after.versions[0]?.card.approval).not.toBeNull()
    expect(after.versions[1]?.card.approval).toBeNull()
    await world.sending.send(card.versions[0]!.card.opportunity.id)
    const again = await flow.approve(card.group.id, seenOf(after))
    expect(again.results.map((r) => r.status)).toEqual(['skipped', 'done'])
    expect(again.results[0]?.reason).toMatch(/sent already/)
  })
})

describe('sending the group with one press', () => {
  it('sends the approved versions one after another with a pause, each its own send; the unapproved one waits', async () => {
    const { channels, flow, sleeps } = setup()
    const card = await flow.create(world.product.id, channels.map((c) => c.id), MASTER)
    await flow.approve(card.group.id, seenOf(card)) // Pinterest is left out
    const out = await flow.sendAll(card.group.id)
    expect(out.results.map((r) => r.status)).toEqual(['done', 'done', 'skipped'])
    expect(out.results[2]?.reason).toMatch(/not approved when you pressed/)
    expect(published()).toBe(2)
    expect(sleeps).toEqual([5000]) // between the two sends, not before the first and not for the one that waits
    expect(out.card.versions.map((v) => v.card.opportunity.state)).toEqual(['confirmed', 'confirmed', 'draft'])
    expect(new Set(out.card.versions.slice(0, 2).map((v) => v.card.lastAction?.id)).size).toBe(2)
  })

  it('sends only what was approved at the press: a version approved, or changed and approved again, while it runs is not sent by it', async () => {
    const { channels, flow } = setup(['reddit', 'x', 'linkedin'])
    const card = await flow.create(world.product.id, channels.map((c) => c.id), MASTER)
    const [v0, v1, v2] = card.versions.map((v) => v.card.opportunity.id) as [string, string, string]
    await call('opportunities.approve', { id: v0 })
    await call('opportunities.approve', { id: v1 })
    let release: () => void = () => undefined
    world.connector.publishGate = new Promise<void>((resolve) => {
      release = resolve
    })
    const sending = flow.sendAll(card.group.id) // holds at the first send
    for (let i = 0; i < 20; i += 1) await new Promise((resolve) => setImmediate(resolve))
    // while it runs: the third version is approved ("for later"), the second is changed and approved again
    await call('opportunities.approve', { id: v2 })
    await call('opportunities.saveDraft', { id: v1, draft: { text: 'Changed after the press.', markup: 'markdown' } })
    await call('opportunities.approve', { id: v1 })
    release()
    const out = await sending
    expect(out.results.map((r) => r.status)).toEqual(['done', 'skipped', 'skipped'])
    expect(out.results[1]?.reason).toMatch(/changed after you pressed Send all/)
    expect(out.results[2]?.reason).toMatch(/not approved when you pressed/)
    expect(published()).toBe(1)
    expect(world.opportunity(v1).state).toBe('ready') // still approved, waiting for its own press
    expect(world.opportunity(v2).state).toBe('ready')
  })

  it('does not send a version whose approval was given again after the press, though its text is the same', async () => {
    const { channels, flow } = setup(['reddit', 'x'])
    const card = await flow.create(world.product.id, channels.map((c) => c.id), MASTER)
    const [v0, v1] = card.versions.map((v) => v.card.opportunity.id) as [string, string]
    await call('opportunities.approve', { id: v0 })
    await call('opportunities.approve', { id: v1 })
    let release: () => void = () => undefined
    world.connector.publishGate = new Promise<void>((resolve) => {
      release = resolve
    })
    const sending = flow.sendAll(card.group.id)
    for (let i = 0; i < 20; i += 1) await new Promise((resolve) => setImmediate(resolve))
    // the approval of the second is withdrawn (its facts changed) and given again: a new approval of the same text
    world.store.invalidateApprovals(v1, 'The facts changed.')
    world.store.updateOpportunity(v1, { state: 'draft' })
    await call('opportunities.approve', { id: v1 })
    release()
    const out = await sending
    expect(out.results.map((r) => r.status)).toEqual(['done', 'skipped'])
    expect(out.results[1]?.reason).toMatch(/changed after you pressed Send all/)
    expect(published()).toBe(1)
  })

  it('does not send a version the owner put off while the group was being sent', async () => {
    const { channels, flow } = setup(['reddit', 'x'])
    const card = await flow.create(world.product.id, channels.map((c) => c.id), MASTER)
    const [v0, v1] = card.versions.map((v) => v.card.opportunity.id) as [string, string]
    await call('opportunities.approve', { id: v0 })
    await call('opportunities.approve', { id: v1 })
    let release: () => void = () => undefined
    world.connector.publishGate = new Promise<void>((resolve) => {
      release = resolve
    })
    const sending = flow.sendAll(card.group.id)
    for (let i = 0; i < 20; i += 1) await new Promise((resolve) => setImmediate(resolve))
    await call('opportunities.defer', { id: v1 })
    release()
    const out = await sending
    expect(out.results.map((r) => r.status)).toEqual(['done', 'skipped'])
    expect(published()).toBe(1)
    expect(world.opportunity(v1).state).toBe('deferred')
  })

  it('leaves a version the owner scheduled for later to its time', async () => {
    const { channels, flow } = setup(['reddit', 'x'])
    const card = await flow.create(world.product.id, channels.map((c) => c.id), MASTER)
    const later = new Date(world.clock.now().getTime() + 86_400_000).toISOString()
    await call('publications.schedule', { id: card.versions[1]!.card.opportunity.id, at: later })
    await flow.approve(card.group.id, seenOf(card))
    const out = await flow.sendAll(card.group.id)
    expect(out.results.map((r) => r.status)).toEqual(['done', 'skipped'])
    expect(out.results[1]?.reason).toMatch(/scheduled for/)
    expect(world.opportunity(card.versions[1]!.card.opportunity.id).state).toBe('ready')
  })

  it('goes on after a version fails: it stops nothing else, and says what happened to it', async () => {
    const { channels, flow } = setup(['reddit', 'x'])
    const card = await flow.create(world.product.id, channels.map((c) => c.id), MASTER)
    await flow.approve(card.group.id, seenOf(card))
    world.connector.publishScript.push({ kind: 'fail', error: 'The site refused the post.' })
    const out = await flow.sendAll(card.group.id)
    expect(out.results.map((r) => r.status)).toEqual(['failed', 'done'])
    expect(out.results[0]?.reason).toMatch(/refused/)
    expect(published()).toBe(1)
    expect(out.card.versions[1]?.card.opportunity.state).toBe('confirmed')
    expect(out.card.versions[0]?.card.opportunity.state).not.toBe('confirmed')
  })

  it('keeps the limits of an account: a send the gate holds is named and the others go on', async () => {
    const { channels, flow } = setup(['reddit', 'x'])
    // the second channel is on the first one's login: one budget
    world.core.db.prepare('UPDATE channels SET account_id = ? WHERE id = ?').run(channels[0]!.accountId, channels[1]!.id)
    for (const c of channels) world.setSettings(c.id, { limits: { perHour: 1, perDay: 10 } })
    const card = await flow.create(world.product.id, channels.map((c) => c.id), MASTER)
    await flow.approve(card.group.id, seenOf(card))
    const out = await flow.sendAll(card.group.id)
    expect(out.results.map((r) => r.status)).toEqual(['done', 'skipped'])
    expect(published()).toBe(1)
  })

  it('refuses a second press while the first is running', async () => {
    const { channels, flow } = setup(['reddit', 'x'])
    const card = await flow.create(world.product.id, channels.map((c) => c.id), MASTER)
    await flow.approve(card.group.id, seenOf(card))
    let release: () => void = () => undefined
    world.connector.publishGate = new Promise<void>((resolve) => {
      release = resolve
    })
    const first = flow.sendAll(card.group.id)
    await expect(flow.sendAll(card.group.id)).rejects.toMatchObject({ code: 'busy' })
    release()
    await first
    expect(published()).toBe(2)
    // and the group is free again
    expect((await flow.sendAll(card.group.id)).results.every((r) => r.status === 'skipped')).toBe(true)
  })
})

describe('scheduling a group of versions at once (DEC-093)', () => {
  it('sets one planned time on every approved version shown to the owner, sends nothing, and lets them go out at that time', async () => {
    const { channels } = setup(['reddit', 'x'])
    const card = (await call('postGroups.create', { productId: world.product.id, channelIds: channels.map((c) => c.id), draft: MASTER })) as PostGroupCard
    await call('postGroups.approve', { id: card.group.id, seen: seenOf(card) })
    const at = new Date(world.clock.now().getTime() + 2 * 3_600_000).toISOString()

    const out = (await call('postGroups.schedule', { id: card.group.id, at, seen: seenOf(card) })) as { card: PostGroupCard; results: { status: string; reason: string; scheduledAt?: string }[] }
    expect(out.results.map((r) => r.status)).toEqual(['done', 'done'])
    expect(out.results.every((r) => r.scheduledAt === at && r.reason.includes(at))).toBe(true)
    expect(out.card.versions.map((v) => v.card.opportunity.scheduledAt)).toEqual([at, at])
    expect(published()).toBe(0)

    // Send all keeps its snapshot rule and skips future-scheduled versions.
    const sentNow = (await call('postGroups.sendAll', { id: card.group.id })) as { results: { status: string; reason: string }[] }
    expect(sentNow.results.map((r) => r.status)).toEqual(['skipped', 'skipped'])
    expect(sentNow.results.every((r) => /scheduled for/.test(r.reason))).toBe(true)
    expect(published()).toBe(0)

    // When the time comes, both go out automatically.
    world.clock.advance(2 * 3_600_000 + 60_000)
    expect(await world.sending.sendDuePublications()).toBe(2)
    expect(published()).toBe(2)
  })

  it('gives a time only to an approved version matching what the owner saw, and names every other with its reason', async () => {
    const { channels, flow } = setup(['reddit', 'x', 'linkedin', 'telegram'])
    const card = await flow.create(world.product.id, channels.map((c) => c.id), MASTER)
    const [v0, _v1, v2, v3] = card.versions.map((v) => v.card.opportunity.id) as [string, string, string, string]
    // v0: approved and unchanged; v1: not approved; v2: edited and re-approved after seen; v3: approved then already sent
    await call('opportunities.approve', { id: v0 })
    await call('opportunities.approve', { id: v2 })
    await call('opportunities.approve', { id: v3 })
    await world.sending.send(v3)
    const seen = seenOf(flow.get(card.group.id))
    await call('opportunities.saveDraft', { id: v2, draft: { title: 'Changed', text: 'Changed after you looked.', markup: 'markdown' } })
    await call('opportunities.approve', { id: v2 })

    const at = new Date(world.clock.now().getTime() + 3_600_000).toISOString()
    const out = flow.scheduleAll(card.group.id, at, seen)
    expect(out.results.map((r) => r.status)).toEqual(['done', 'skipped', 'skipped', 'skipped'])
    expect(out.results[1]?.reason).toMatch(/not approved yet/)
    expect(out.results[2]?.reason).toMatch(/changed after you looked/)
    expect(out.results[3]?.reason).toMatch(/sent already/)
    expect(out.card.versions.map((v) => v.card.opportunity.scheduledAt)).toEqual([at, null, null, null])

    // Unseen version and stale approval are skipped too.
    const unseen = flow.scheduleAll(card.group.id, at, {})
    expect(unseen.results[0]).toMatchObject({ status: 'skipped', reason: expect.stringMatching(/not shown to you/) })
    world.core.db.prepare('UPDATE accounts SET identity = ? WHERE id = ?').run('someone_else', channels[0]!.accountId)
    const stale = flow.scheduleAll(card.group.id, at, seenOf(flow.get(card.group.id)))
    expect(stale.results[0]).toMatchObject({ status: 'skipped', reason: expect.stringMatching(/approval no longer applies/) })
  })

  it('refuses an invalid date or malformed seen without changing any version', async () => {
    const { channels, flow } = setup(['reddit', 'x'])
    const card = await flow.create(world.product.id, channels.map((c) => c.id), MASTER)
    await flow.approve(card.group.id, seenOf(card))
    expect(() => flow.scheduleAll(card.group.id, 'not-a-date', seenOf(card))).toThrow(/not a valid date/)
    expect(() => flow.scheduleAll(card.group.id, '2026-12-05T10:00:00.000Z', null as never)).toThrow(/which text of each version/)
    expect(() => flow.enqueueAll(card.group.id, [] as never)).toThrow(/which text of each version/)
    expect(flow.get(card.group.id).versions.every((v) => v.card.opportunity.scheduledAt === null)).toBe(true)
  })

  it('spreads approved versions onto the next free posting time of each channel, skips channels without posting times with their reason, and respects taken slots', async () => {
    const { channels } = setup(['reddit', 'x', 'linkedin'])
    // Channel 0: Mon 10:00 UTC; Channel 1: no posting times; Channel 2: Tue 14:00 UTC (with the first Tue slot already taken by another post).
    const mon = { weekday: 1, hour: 10, minute: 0 }
    const tue = { weekday: 2, hour: 14, minute: 0 }
    world.setSettings(channels[0]!.id, { postingSlots: [mon] })
    world.setSettings(channels[1]!.id, { postingSlots: [] })
    world.setSettings(channels[2]!.id, { postingSlots: [tue] })
    // Take channel 2's very next slot with another post so the group version must land on the week after.
    const blocker = (await call('publications.create', { channelId: channels[2]!.id, draft: { title: 'Earlier', text: 'Earlier post' } })) as { opportunity: { id: string } }
    const firstTue = ((await call('publications.enqueue', { id: blocker.opportunity.id })) as { opportunity: { scheduledAt: string } }).opportunity.scheduledAt

    const card = (await call('postGroups.create', { productId: world.product.id, channelIds: channels.map((c) => c.id), draft: MASTER })) as PostGroupCard
    await call('postGroups.approve', { id: card.group.id, seen: seenOf(card) })
    const out = (await call('postGroups.enqueue', { id: card.group.id, seen: seenOf(card) })) as { card: PostGroupCard; results: { channelLabel: string; status: string; reason: string; scheduledAt?: string }[] }

    expect(out.results.map((r) => r.status)).toEqual(['done', 'skipped', 'done'])
    expect(out.results[1]?.channelLabel).toContain('target-1')
    expect(out.results[1]?.reason).toMatch(/has no posting times yet/)
    expect(out.card.versions[1]?.card.opportunity.scheduledAt).toBeNull()
    expect(out.card.versions[0]?.card.opportunity.scheduledAt).not.toBeNull()
    expect(out.card.versions[2]?.card.opportunity.scheduledAt).not.toBeNull()
    expect(out.card.versions[2]?.card.opportunity.scheduledAt).not.toBe(firstTue)
    expect(Date.parse(out.card.versions[2]!.card.opportunity.scheduledAt!)).toBeGreaterThan(Date.parse(firstTue))
    expect(out.card.versions[0]?.card.opportunity.scheduledAt).not.toBe(out.card.versions[2]?.card.opportunity.scheduledAt)
    expect(published()).toBe(0)

    // Send all leaves the two scheduled versions alone and still sends the one unscheduled approved version (channel 1).
    const sent = (await call('postGroups.sendAll', { id: card.group.id })) as { results: { status: string; reason: string }[] }
    expect(sent.results.map((r) => r.status)).toEqual(['skipped', 'done', 'skipped'])
    expect(published()).toBe(1)
  })

  it('refuses to schedule a group while another group step is running', async () => {
    const { channels, flow, helper } = setup(['reddit', 'x'])
    const card = await flow.create(world.product.id, channels.map((c) => c.id), MASTER)
    helper.during = async () => {
      expect(() => flow.scheduleAll(card.group.id, '2026-12-05T10:00:00.000Z', seenOf(card))).toThrow(/being worked on right now/)
      expect(() => flow.enqueueAll(card.group.id, seenOf(card))).toThrow(/being worked on right now/)
    }
    await flow.adapt(card.group.id, undefined, false)
  })
})
