// A send whose result is not known: how it is reconciled, and how the owner settles it.

import { afterEach, describe, expect, it } from 'vitest'
import { NOT_FOUND_REASON, UNKNOWN_WAIT_MS } from './sending'
import { sendingHelpers } from './sending-fixture'
import { makeWorld, closeWorld, type World } from './test-fixture'

let world: World
afterEach(async () => {
  await closeWorld(world)
})

const { sending, publishCalls, sendBlocked } = sendingHelpers(() => world)

describe('reconciliation (REQ-004 criterion 3, REQ-005 criterion 10)', () => {
  it('confirms an unknown result when the publication is found, recording the reference', async () => {
    world = makeWorld()
    world.connector.publishScript.push({ kind: 'unknown', visible: true })
    const opp = await world.readyReply()
    await sending().send(opp.id)

    const action = await sending().reconcile(opp.id)

    expect(action?.state).toBe('confirmed')
    expect(action?.resultUrl).toMatch(/#published-1$/)
    expect(action?.resultExternalId).toBe('fake-pub-1')
    expect(action?.completedAt).toBe(world.clock.now().toISOString())
    expect(world.opportunity(opp.id).state).toBe('confirmed')
    expect(publishCalls()).toBe(1)
    expect(world.core.runs.list().some((r) => r.kind === 'reconcile' && r.status === 'ok')).toBe(true)
  })

  it('keeps the result unknown while the platform shows nothing, and never resends blindly', async () => {
    world = makeWorld()
    world.connector.publishScript.push({ kind: 'unknown', visible: false })
    const opp = await world.readyReply()
    await sending().send(opp.id)

    world.clock.advance(UNKNOWN_WAIT_MS - 60_000)
    const action = await sending().reconcile(opp.id)

    expect(action?.state).toBe('unknown')
    expect(world.opportunity(opp.id).state).toBe('unknown_result')
    expect(world.opportunity(opp.id).reason).toMatch(/Not found on the platform yet/)
    expect((await sendBlocked(world.opportunity(opp.id))).code).toBe('unknown_pending')
    expect(publishCalls()).toBe(1)
  })

  it('marks the attempt failed after 10 minutes without a trace, returning the item to review', async () => {
    world = makeWorld()
    world.connector.publishScript.push({ kind: 'unknown', visible: false })
    const opp = await world.readyReply()
    await sending().send(opp.id)

    world.clock.advance(UNKNOWN_WAIT_MS + 1000)
    const action = await sending().reconcile(opp.id)

    expect(action?.state).toBe('failed')
    expect(action?.error).toBe(NOT_FOUND_REASON)
    const after = world.opportunity(opp.id)
    expect(after.state).toBe('awaiting_approval')
    expect(after.reason).toMatch(/safe to retry after review/)
    expect(publishCalls()).toBe(1) // reconciliation itself never publishes

    await world.core.router.call('opportunities.approve', { id: opp.id })
    expect((await sending().send(opp.id)).state).toBe('confirmed')
    expect(publishCalls()).toBe(2)
  })

  it('stays unknown when the platform cannot be checked', async () => {
    world = makeWorld()
    world.connector.publishScript.push({ kind: 'unknown' })
    const opp = await world.readyReply()
    await sending().send(opp.id)
    world.clock.advance(UNKNOWN_WAIT_MS * 3)
    world.connector.findPublishedError = new Error('login expired')

    const action = await sending().reconcile(opp.id)

    expect(action?.state).toBe('unknown')
    expect(world.opportunity(opp.id).reason).toMatch(/Could not check the platform/)
  })

  it('returns null when nothing is pending', async () => {
    world = makeWorld()
    const opp = await world.readyReply()
    expect(await sending().reconcile(opp.id)).toBeNull()
  })

  it('turns an attempt left "sending" by a stopped application into an unknown result after launch, then reconciles it', async () => {
    world = makeWorld()
    const opp = await world.readyReply()
    const draft = world.core.repos.latestDraft(opp.id)!
    const approval = world.card(opp.id).approval!
    // Simulate a crash in the middle of an attempt: the row says 'sending' but no process is working on it.
    world.core.db
      .prepare(
        `INSERT INTO send_actions (id, opportunity_id, draft_id, approval_id, content_hash, account_id, destination, state, attempted_at, authorization_basis)
         VALUES ('crashed', ?, ?, ?, ?, ?, ?, 'sending', ?, 'user approval x')`
      )
      .run(opp.id, draft.id, approval.id, approval.contentHash, world.account.id, approval.destination, world.clock.now().toISOString())
    world.store.updateOpportunity(opp.id, { state: 'sending' })
    world.connector.published.push({ request: { kind: 'reply', destination: approval.destination, parentExternalId: null, title: null, text: draft.text, link: null, attachments: [] }, ticket: {} as never, visible: true, ref: { url: 'https://fake.test/found', externalId: 'found-1' } })

    const resolved = await sending().reconcileAllUnknown()

    expect(resolved).toBe(1)
    const action = world.core.repos.action('crashed')
    expect(action.state).toBe('confirmed')
    expect(action.resultUrl).toBe('https://fake.test/found')
    expect(world.opportunity(opp.id).state).toBe('confirmed')
  })

  it('leaves attempts it cannot resolve yet as unknown and counts only the resolved ones', async () => {
    world = makeWorld()
    world.connector.publishScript.push({ kind: 'unknown', visible: false }, { kind: 'unknown', visible: true })
    const a = await world.readyReply()
    const b = await world.readyReply()
    await sending().send(a.id)
    await sending().send(b.id)

    const resolved = await sending().reconcileAllUnknown()

    expect(resolved).toBe(1)
    expect(world.core.repos.lastAction(a.id)?.state).toBe('unknown')
    expect(world.core.repos.lastAction(b.id)?.state).toBe('confirmed')
  })
})

describe('reconciliation asks for the right thing and does not over-trust the answer', () => {
  const verifiedKeys = (): string[] => {
    const keys: string[] = []
    world.core.services.channels = { markCapabilityVerified: (_id, key) => void keys.push(key) }
    return keys
  }

  it('passes the time of the attempt so an older identical publication cannot be mistaken for it', async () => {
    world = makeWorld()
    world.connector.publishScript.push({ kind: 'unknown', visible: false })
    const opp = await world.readyReply()
    const first = await sending().send(opp.id)
    const draft = world.core.repos.latestDraft(opp.id)!
    // An earlier, identical publication of the same text exists on the platform.
    world.connector.published.push({
      request: { kind: 'reply', destination: first.destination, parentExternalId: null, title: null, text: draft.text, link: null, attachments: [] },
      ticket: {} as never,
      visible: true,
      ref: { url: 'https://fake.test/older', externalId: 'older-1' },
      createdAt: new Date(world.clock.now().getTime() - 3_600_000).toISOString()
    })
    world.clock.advance(60_000)

    const after = await sending().reconcile(opp.id)

    expect(world.connector.findPublishedRequests.at(-1)?.attemptedAt).toBe(first.attemptedAt)
    expect(after?.state).toBe('unknown')
    expect(world.opportunity(opp.id).state).toBe('unknown_result')
  })

  it('does not accept a match that is the result of another confirmed send', async () => {
    world = makeWorld()
    const sent = await world.readyReply()
    const done = await sending().send(sent.id)
    world.connector.publishScript.push({ kind: 'unknown', visible: false })
    const pending = await world.readyReply({ text: 'A different reply entirely.' })
    const attempt = await sending().send(pending.id)
    world.connector.published.push({
      request: { kind: 'reply', destination: attempt.destination, parentExternalId: null, title: null, text: 'A different reply entirely.', link: null, attachments: [] },
      ticket: {} as never,
      visible: true,
      ref: { url: done.resultUrl as string, externalId: done.resultExternalId as string },
      createdAt: new Date(world.clock.now().getTime() + 1000).toISOString()
    })
    world.clock.advance(60_000)

    const after = await sending().reconcile(pending.id)

    expect(after?.state).toBe('unknown')
    expect(world.core.repos.lastAction(pending.id)?.state).toBe('unknown')
  })

  it('marks capabilities verified from a reconciled match only when it is a specific, unused platform object', async () => {
    world = makeWorld()
    const keys = verifiedKeys()
    world.connector.publishScript.push({ kind: 'unknown', visible: true })
    const opp = await world.readyReply()
    await sending().send(opp.id)
    expect(keys).toEqual([])

    expect((await sending().reconcile(opp.id))?.state).toBe('confirmed')
    expect(keys).toEqual(['publish_reply', 'verify_send'])
  })

  it('confirms a match without a platform id, but does not treat it as proof that the channel can publish', async () => {
    world = makeWorld()
    const keys = verifiedKeys()
    world.connector.publishScript.push({ kind: 'unknown', visible: false })
    const opp = await world.readyReply()
    await sending().send(opp.id)
    world.connector.findPublished = async () => ({ url: 'https://fake.test/some-link', externalId: '' })
    world.clock.advance(60_000)

    const after = await sending().reconcile(opp.id)

    expect(after?.state).toBe('confirmed')
    expect(after?.resultUrl).toBe('https://fake.test/some-link')
    expect(keys).toEqual([])
  })

  it('still verifies the capabilities after a direct confirmed send', async () => {
    world = makeWorld()
    const keys = verifiedKeys()
    await sending().send((await world.readyReply()).id)
    expect(keys).toEqual(['publish_reply', 'verify_send'])
  })
})

describe('the owner settles an unknown result (opportunities.resolveUnknown)', () => {
  const unknownItem = async () => {
    world.connector.publishScript.push({ kind: 'unknown', visible: false })
    const opp = await world.readyReply()
    const action = await sending().send(opp.id)
    expect(action.state).toBe('unknown')
    return { opp, action }
  }
  const logs = (): string[] => world.core.log.list(50).map((l) => l.message)

  it('published: confirms the attempt with the given link, notes who resolved it, and logs it', async () => {
    world = makeWorld()
    const { opp, action } = await unknownItem()

    const card = await world.core.router.call('opportunities.resolveUnknown', { id: opp.id, outcome: 'published', url: ' https://fake.test/r/test/comments/d1/mine ' })

    expect(card.opportunity.state).toBe('confirmed')
    expect(card.lastAction).toMatchObject({ id: action.id, state: 'confirmed', resultUrl: 'https://fake.test/r/test/comments/d1/mine', resultExternalId: null, error: null })
    expect(card.lastAction?.authorizationBasis).toMatch(/^user approval .*; resolved by owner$/)
    expect(card.lastAction?.completedAt).toBe(world.clock.now().toISOString())
    expect(logs().some((m) => /Owner confirmed that the unknown send .* was published/.test(m))).toBe(true)
    expect((await sendBlocked(world.opportunity(opp.id))).code).toBe('already_sent')
    expect(publishCalls()).toBe(1)
  })

  it('published without a link is allowed', async () => {
    world = makeWorld()
    const { opp } = await unknownItem()
    const card = await world.core.router.call('opportunities.resolveUnknown', { id: opp.id, outcome: 'published' })
    expect(card.lastAction).toMatchObject({ state: 'confirmed', resultUrl: null })
  })

  it('not_published: fails the attempt with the owner\'s statement and returns the item to review; a fresh approval is required', async () => {
    world = makeWorld()
    const { opp, action } = await unknownItem()

    const card = await world.core.router.call('opportunities.resolveUnknown', { id: opp.id, outcome: 'not_published' })

    expect(card.lastAction).toMatchObject({ id: action.id, state: 'failed', error: 'Owner confirmed it was not published' })
    expect(card.opportunity.state).toBe('awaiting_approval')
    expect(card.opportunity.reason).toMatch(/not published/)
    expect(card.approval).toBeNull()
    expect(logs().some((m) => /Owner confirmed that the unknown send .* was not published/.test(m))).toBe(true)
    expect((await sendBlocked(world.opportunity(opp.id))).code).toBe('not_ready')

    await world.core.router.call('opportunities.approve', { id: opp.id })
    expect((await sending().send(opp.id)).state).toBe('confirmed')
    expect(publishCalls()).toBe(2)
  })

  it('also settles an attempt a stopped application left in "sending"', async () => {
    world = makeWorld()
    const opp = await world.readyReply()
    const draft = world.core.repos.latestDraft(opp.id)!
    const approval = world.card(opp.id).approval!
    world.core.db
      .prepare(
        `INSERT INTO send_actions (id, opportunity_id, draft_id, approval_id, content_hash, account_id, destination, state, attempted_at, authorization_basis)
         VALUES ('crashed', ?, ?, ?, ?, ?, ?, 'sending', ?, 'user approval x')`
      )
      .run(opp.id, draft.id, approval.id, approval.contentHash, world.account.id, approval.destination, world.clock.now().toISOString())
    world.store.updateOpportunity(opp.id, { state: 'sending' })

    const card = await world.core.router.call('opportunities.resolveUnknown', { id: opp.id, outcome: 'not_published' })
    expect(card.lastAction?.state).toBe('failed')
  })

  it.each([
    ['an item that was never sent', async () => (await world.readyReply()).id],
    ['an item that was already confirmed', async () => { const o = await world.readyReply(); await sending().send(o.id); return o.id }],
    ['an item whose attempt failed', async () => { world.connector.publishScript.push({ kind: 'fail', error: 'Rate limit exceeded' }); const o = await world.readyReply(); await sending().send(o.id); return o.id }]
  ])('refuses %s', async (_name, make) => {
    world = makeWorld()
    const id = await make()
    await expect(world.core.router.call('opportunities.resolveUnknown', { id, outcome: 'published' })).rejects.toMatchObject({ code: 'invalid_state' })
    await expect(world.core.router.call('opportunities.resolveUnknown', { id, outcome: 'not_published' })).rejects.toMatchObject({ code: 'invalid_state' })
  })

  it('refuses a link that is not an http(s) address and leaves the item unknown', async () => {
    world = makeWorld()
    const { opp } = await unknownItem()
    await expect(world.core.router.call('opportunities.resolveUnknown', { id: opp.id, outcome: 'published', url: 'javascript:alert(1)' })).rejects.toMatchObject({ code: 'invalid_input' })
    expect(world.opportunity(opp.id).state).toBe('unknown_result')
  })

  it('works even when the platform cannot be checked at all', async () => {
    world = makeWorld()
    const { opp } = await unknownItem()
    world.connector.findPublishedError = new Error('login expired')
    world.clock.advance(60 * 60_000)
    expect((await sending().reconcile(opp.id))?.state).toBe('unknown')
    expect((await world.core.router.call('opportunities.resolveUnknown', { id: opp.id, outcome: 'not_published' })).opportunity.state).toBe('awaiting_approval')
  })

  it('never auto-fails an unknown send on a browser-only universal channel after 10 minutes', async () => {
    world = makeWorld()
    const { opp } = await unknownItem()
    // Simulate a browser-only social channel backed by UniversalConnector without a site profile (reads = 0).
    world.core.db.prepare('UPDATE channels SET reads = 0 WHERE id = ?').run(world.channel.id)
    Object.defineProperty(world.connector, 'id', { value: 'universal' })
    world.clock.advance(UNKNOWN_WAIT_MS + 60_000)

    const after = await sending().reconcile(opp.id)
    expect(after?.state).toBe('unknown')
    expect(world.opportunity(opp.id).state).toBe('unknown_result')
    expect(world.opportunity(opp.id).reason).toMatch(/did not spot the post automatically/i)
  })

  it('lets the owner re-check or mark published an attempt that was earlier auto-closed as not found after 10 minutes', async () => {
    world = makeWorld()
    const { opp } = await unknownItem()
    world.clock.advance(UNKNOWN_WAIT_MS + 1000)
    expect((await sending().reconcile(opp.id))?.state).toBe('failed')
    expect(world.opportunity(opp.id).state).toBe('awaiting_approval')

    // Background reconcileAllUnknown ignores already-failed attempts.
    expect(await sending().reconcileAllUnknown()).toBe(0)

    // Explicit Check the platform still confirms it if the post now shows up on the platform.
    world.connector.findPublished = async () => ({ url: 'https://fake.test/live-post', externalId: 'ext-live-1' })
    const confirmed = await sending().reconcile(opp.id)
    expect(confirmed).toMatchObject({ state: 'confirmed', resultUrl: 'https://fake.test/live-post', resultExternalId: 'ext-live-1' })
    expect(world.opportunity(opp.id).state).toBe('confirmed')

    // And explicit "It was published" settles a not-found-failed item as confirmed without re-sending.
    const second = await unknownItem()
    world.clock.advance(UNKNOWN_WAIT_MS + 1000)
    expect((await sending().reconcile(second.opp.id))?.state).toBe('failed')
    const card = await world.core.router.call('opportunities.resolveUnknown', { id: second.opp.id, outcome: 'published', url: 'https://fake.test/manual-link' })
    expect(card.opportunity.state).toBe('confirmed')
    expect(card.lastAction).toMatchObject({ state: 'confirmed', resultUrl: 'https://fake.test/manual-link' })
  })
})
