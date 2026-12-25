// A confirmed send and its results, one attempt at a time, and the limits of an account across its channels and products.

import { afterEach, describe, expect, it } from 'vitest'
import { TakeoverError, TicketError, type PublishRequest } from '../ports'
import { SendBlockedError } from './gate'
import { sendingHelpers } from './sending-fixture'
import { makeWorld, closeWorld, type World } from './test-fixture'

let world: World
afterEach(async () => {
  await closeWorld(world)
})

const { sending, publishCalls, commentOf, sendBlocked } = sendingHelpers(() => world)

describe('SendGate (d): limits are aggregated per account across channels (REQ-004 criterion 5)', () => {
  it("counts sends from the account's other channels against this channel's hourly limit", async () => {
    world = makeWorld({ settings: { limits: { perHour: 2, perDay: 20 } } })
    const second = world.addChannel({ target: 'r/second' })

    // Two sends through the first channel use up the account's hourly allowance...
    for (let i = 0; i < 2; i++) {
      const opp = await world.readyReply()
      expect((await sending().send(opp.id)).state).toBe('confirmed')
    }
    // ...so the second channel, which has not sent anything itself, is blocked too.
    const other = await world.readyReply({ channel: second })
    const block = await sendBlocked(other)

    expect(block.code).toBe('limit_hour')
    expect(block.reasons.join(' ')).toMatch(/2 send\(s\) across all its channels/)
    expect(publishCalls()).toBe(2)
  })

  it('applies the daily limit once the hourly window has passed', async () => {
    world = makeWorld({ settings: { limits: { perHour: 2, perDay: 3 } } })
    for (let i = 0; i < 2; i++) await sending().send((await world.readyReply()).id)
    world.clock.advance(61 * 60_000)
    await sending().send((await world.readyReply()).id)

    world.clock.advance(61 * 60_000)
    const blocked = await sendBlocked(await world.readyReply())

    expect(blocked.code).toBe('limit_day')
    world.clock.advance(23 * 60 * 60_000)
    expect((await sending().send(world.core.db.prepare("SELECT id FROM opportunities WHERE state = 'ready'").pluck().get() as string)).state).toBe('confirmed')
  })

  it('does not count attempts that definitely failed', async () => {
    world = makeWorld({ settings: { limits: { perHour: 1, perDay: 5 } } })
    world.connector.publishScript.push({ kind: 'fail', error: 'rejected by the site' })
    const first = await world.readyReply()
    expect((await sending().send(first.id)).state).toBe('failed')

    const second = await world.readyReply()
    expect((await sending().send(second.id)).state).toBe('confirmed')
  })

  it('counts unknown results, because they may have been published', async () => {
    world = makeWorld({ settings: { limits: { perHour: 1, perDay: 5 } } })
    world.connector.publishScript.push({ kind: 'unknown' })
    expect((await sending().send((await world.readyReply()).id)).state).toBe('unknown')
    expect((await sendBlocked(await world.readyReply())).code).toBe('limit_hour')
  })
})

describe('confirmed send (REQ-004 criterion 4, REQ-006 criterion 11)', () => {
  it('records link, platform id, time, authorization basis and knowledge version, verifies capabilities, and logs the run', async () => {
    world = makeWorld()
    const verified: [string, string][] = []
    world.core.services.channels = { markCapabilityVerified: (_id, key) => void verified.push([_id, key]) }
    const opp = await world.newOpportunity()
    // An AI-style draft carries the knowledge version it was prepared from.
    world.store.insertDraft(opp.id, { title: null, text: 'It builds a chart from your birth data.', link: null, attachments: [] }, { knowledgeVersionId: 'pv-7', usedClaimLineageIds: ['lin-c1'], rationale: 'from c1', author: 'ai' })
    world.store.updateOpportunity(opp.id, { state: 'awaiting_approval' })
    await world.core.router.call('opportunities.approve', { id: opp.id })
    const approval = world.card(opp.id).approval!

    const action = await sending().send(opp.id)

    expect(action.state).toBe('confirmed')
    expect(action.resultUrl).toMatch(/#published-1$/)
    expect(action.resultExternalId).toBe('fake-pub-1')
    expect(action.completedAt).toBe(world.clock.now().toISOString())
    expect(action.attemptedAt).toBe(world.clock.now().toISOString())
    expect(action.authorizationBasis).toBe(`user approval ${approval.id}`)
    expect(action.knowledgeVersionId).toBe('pv-7')
    expect(action.destination).toBe(commentOf(opp).url)
    expect(action.contentHash).toBe(approval.contentHash)
    expect(world.opportunity(opp.id).state).toBe('confirmed')
    expect(verified.map((v) => v[1])).toEqual(['publish_reply', 'verify_send'])
    const run = world.core.runs.list().find((r) => r.kind === 'send')!
    expect(run.status).toBe('ok')
    expect(run.summary).toMatch(/Reply sent/)
  })

  it('performs the publication through the browser session with the issued ticket, and revokes the ticket afterwards', async () => {
    world = makeWorld()
    const opp = await world.readyReply()
    await sending().send(opp.id)

    const { ticket } = world.connector.published[0]
    expect(world.browser.page(world.account.id).log.some((l) => l.startsWith('fill #fake-text'))).toBe(true)
    expect(() => world.core.tickets.assertValid(ticket)).toThrow(TicketError)
  })

  it('refuses a second send of an item that was already sent', async () => {
    world = makeWorld()
    const opp = await world.readyReply()
    await sending().send(opp.id)
    const block = await sendBlocked(opp)
    expect(block.code).toBe('already_sent')
    expect(publishCalls()).toBe(1)
  })

  it('lets a connector act only with a genuine ticket for the right account', async () => {
    world = makeWorld()
    const opp = await world.readyReply()
    const { connector, ctx } = world.core.connectorContext(world.channel.id)
    const request: PublishRequest = { kind: 'reply', destination: commentOf(opp).url, parentExternalId: null, title: null, text: 'x', link: null, attachments: [] }
    const forged = { id: 'x', actionId: 'a', contentHash: 'h', accountId: world.account.id, destination: request.destination, expiresAt: Date.now() + 1000, signature: 'ab'.repeat(32) }
    await expect(connector.publish(ctx, forged, request)).rejects.toBeInstanceOf(TicketError)
    expect(world.connector.published).toHaveLength(0)
  })
})

describe('failed and unknown results (REQ-004 criterion 3, REQ-005 criterion 10)', () => {
  it('returns a definitely failed send to review with the error, and needs a fresh approval to retry', async () => {
    world = makeWorld()
    world.connector.publishScript.push({ kind: 'fail', error: 'Rate limit exceeded' })
    const opp = await world.readyReply()

    const action = await sending().send(opp.id)

    expect(action.state).toBe('failed')
    expect(action.error).toBe('Rate limit exceeded')
    const after = world.opportunity(opp.id)
    expect(after.state).toBe('awaiting_approval')
    expect(after.reason).toMatch(/Rate limit exceeded/)
    expect((await sendBlocked(after)).code).toBe('not_ready')

    await world.core.router.call('opportunities.approve', { id: opp.id })
    expect((await sending().send(opp.id)).state).toBe('confirmed')
    const rows = world.core.db.prepare('SELECT state FROM send_actions ORDER BY rowid').all() as { state: string }[]
    expect(rows.map((r) => r.state)).toEqual(['failed', 'confirmed'])
  })

  it('treats a rejected ticket as definitely not sent', async () => {
    world = makeWorld()
    world.connector.publishScript.push({ kind: 'throw', error: new TicketError('forged') })
    const opp = await world.readyReply()
    expect((await sending().send(opp.id)).state).toBe('failed')
  })

  it('marks an unconfirmed submission as unknown and blocks every further attempt', async () => {
    world = makeWorld()
    world.connector.publishScript.push({ kind: 'unknown', error: 'The page did not show a result' })
    const opp = await world.readyReply()

    const action = await sending().send(opp.id)

    expect(action.state).toBe('unknown')
    expect(action.completedAt).toBeNull()
    expect(world.opportunity(opp.id).state).toBe('unknown_result')
    const block = await sendBlocked(world.opportunity(opp.id))
    expect(block.code).toBe('unknown_pending')
    expect(block.reasons.join(' ')).toMatch(/reconciled/)
    expect(publishCalls()).toBe(1)
  })

  it('treats ANY exception from the connector after the ticket was used as unknown, never as a retryable failure', async () => {
    world = makeWorld()
    world.connector.publishScript.push({ kind: 'throw', error: new Error('socket hang up'), visible: true })
    const opp = await world.readyReply()

    const action = await sending().send(opp.id)

    expect(action.state).toBe('unknown')
    expect(action.error).toMatch(/socket hang up/)
    expect((await sendBlocked(world.opportunity(opp.id))).code).toBe('unknown_pending')
    expect(publishCalls()).toBe(1)
  })

  it('treats losing the browser to the owner during the send as unknown', async () => {
    world = makeWorld()
    world.connector.publishScript.push({ kind: 'throw', error: new TakeoverError() })
    const opp = await world.readyReply()
    const action = await sending().send(opp.id)
    expect(action.state).toBe('unknown')
    expect(action.error).toMatch(/took control/)
  })

  it('treats a confirmation without link or id as unknown', async () => {
    world = makeWorld()
    world.connector.publish = async () => ({ status: 'confirmed', url: '', externalId: '' })
    const opp = await world.readyReply()
    expect((await sending().send(opp.id)).state).toBe('unknown')
  })
})

describe('concurrency: one attempt only (REQ-004 criteria 3 and 5)', () => {
  it('two simultaneous send() calls produce exactly one publish', async () => {
    world = makeWorld()
    const opp = await world.readyReply()
    let release!: () => void
    world.connector.publishGate = new Promise<void>((resolve) => (release = resolve))

    const first = sending().send(opp.id)
    const second = sending().send(opp.id)
    await new Promise((resolve) => setTimeout(resolve, 25))
    expect(publishCalls()).toBe(1) // the second call has not reached the connector while the first is in flight
    release()
    const results = await Promise.allSettled([first, second])

    expect(publishCalls()).toBe(1)
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
    const rejected = results.find((r) => r.status === 'rejected') as PromiseRejectedResult
    expect(rejected.reason).toBeInstanceOf(SendBlockedError)
    expect(world.core.db.prepare('SELECT COUNT(*) c FROM send_actions').pluck().get()).toBe(1)
  })

  it('serializes sends of one account so limits cannot be exceeded by racing calls', async () => {
    world = makeWorld({ settings: { limits: { perHour: 1, perDay: 5 } } })
    const a = await world.readyReply()
    const b = await world.readyReply()

    const results = await Promise.allSettled([sending().send(a.id), sending().send(b.id)])

    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
    expect(publishCalls()).toBe(1)
  })

  it('the database itself refuses a second open attempt for the same opportunity', async () => {
    world = makeWorld()
    const opp = await world.readyReply()
    await sending().send(opp.id)
    const draft = world.core.repos.latestDraft(opp.id)!
    const approval = world.card(opp.id).approval!
    const insert = () =>
      world.core.db
        .prepare(
          `INSERT INTO send_actions (id, opportunity_id, draft_id, approval_id, content_hash, account_id, destination, state, attempted_at, authorization_basis)
           VALUES ('dup', ?, ?, ?, 'h', ?, 'd', 'sending', 'now', 'x')`
        )
        .run(opp.id, draft.id, approval.id, world.account.id)
    expect(insert).toThrow(/UNIQUE/)
  })

  it('a crashed attempt can never leave the connector with a usable ticket', async () => {
    world = makeWorld()
    const opp = await world.readyReply()
    world.connector.publishScript.push({ kind: 'throw', error: new Error('boom') })
    await sending().send(opp.id)
    expect(() => world.core.tickets.assertValid(world.connector.published[0].ticket)).toThrow(TicketError)
  })
})

describe('limits are the account\'s budget, shared by all its channels (REQ-004 criterion 5)', () => {
  it('compares each channel\'s own ceiling with what the whole account has sent', async () => {
    world = makeWorld({ settings: { limits: { perHour: 5, perDay: 50 } } })
    const strict = world.addChannel({ target: 'r/strict', settings: { limits: { perHour: 1, perDay: 50 } } })

    expect((await sending().send((await world.readyReply()).id)).state).toBe('confirmed') // via the generous channel

    // The strict channel has sent nothing itself, but the account already used its one allowed send there.
    const blocked = await sendBlocked(await world.readyReply({ channel: strict }))
    expect(blocked.code).toBe('limit_hour')
    expect(blocked.reasons.join(' ')).toMatch(/1 send\(s\) across all its channels/)

    // The generous channel keeps going: 1 of its 5.
    expect((await sending().send((await world.readyReply()).id)).state).toBe('confirmed')
    expect(publishCalls()).toBe(2)
  })

  it('an account of its own has its own budget', async () => {
    world = makeWorld({ settings: { limits: { perHour: 1, perDay: 5 } } })
    const other = world.addAccount({ label: 'Other', identity: 'other_acc' })
    const separate = world.addChannel({ accountId: other.id, target: 'r/separate' })

    expect((await sending().send((await world.readyReply()).id)).state).toBe('confirmed')
    // The main account used up its hour; a second send from it is held back ...
    expect((await sendBlocked(await world.readyReply())).code).toBe('limit_hour')
    // ... while the other account has not sent anything yet (in another discussion: one login speaks per discussion).
    expect((await sending().send((await world.readyReply({ channel: separate, discussionId: 'd2' })).id)).state).toBe('confirmed')
    expect(publishCalls()).toBe(2)
  })
})

describe('one account reused by two products keeps the shared-account rules (DEC-009 point 1, REQ-004)', () => {
  /** The world's account belongs to product A; product B deliberately reuses it for a channel of its own. */
  const twoProducts = (settings = { limits: { perHour: 2, perDay: 10 } }) => {
    world = makeWorld({ settings })
    const productB = world.addProduct('Second product')
    const channelB = world.addChannel({ productId: productB.id, target: 'r/second_product' })
    expect(channelB.productId).toBe(productB.id)
    expect(channelB.accountId).toBe(world.account.id)
    return { channelA: world.channel, channelB }
  }

  it('counts the sends of both products against one account budget', async () => {
    const { channelB } = twoProducts({ limits: { perHour: 2, perDay: 10 } })

    expect((await sending().send((await world.readyReply()).id)).state).toBe('confirmed') // product A
    expect((await sending().send((await world.readyReply({ channel: channelB })).id)).state).toBe('confirmed') // product B

    // Each product has sent one; the account has sent two, so neither product may send a third.
    for (const channel of [world.channel, channelB]) {
      const blocked = await sendBlocked(await world.readyReply({ channel }))
      expect(blocked.code).toBe('limit_hour')
      expect(blocked.reasons.join(' ')).toMatch(/2 send\(s\) across all its channels/)
    }
    expect(publishCalls()).toBe(2)
  })

  it('applies the daily budget the same way across products', async () => {
    const { channelB } = twoProducts({ limits: { perHour: 10, perDay: 1 } })
    expect((await sending().send((await world.readyReply({ channel: channelB })).id)).state).toBe('confirmed')
    expect((await sendBlocked(await world.readyReply())).code).toBe('limit_day')
  })

  it('lets only one send of the shared account run at a time, whichever product it belongs to', async () => {
    const { channelB } = twoProducts({ limits: { perHour: 1, perDay: 5 } })
    const a = await world.readyReply()
    const b = await world.readyReply({ channel: channelB })

    const results = await Promise.allSettled([sending().send(a.id), sending().send(b.id)])

    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
    expect(publishCalls()).toBe(1)
  })

  it('never runs two publishes of the shared account side by side', async () => {
    const { channelB } = twoProducts()
    const a = await world.readyReply()
    const b = await world.readyReply({ channel: channelB })
    let release!: () => void
    world.connector.publishGate = new Promise<void>((resolve) => (release = resolve))

    const first = sending().send(a.id)
    const second = sending().send(b.id)
    await new Promise((resolve) => setTimeout(resolve, 25))
    expect(publishCalls()).toBe(1) // product B waits for product A's send to finish
    release()
    await Promise.all([first, second])
    expect(publishCalls()).toBe(2)
  })

  it('stops the sends of both products while the owner controls the shared browser session', async () => {
    const { channelB } = twoProducts()
    const a = await world.readyReply()
    const b = await world.readyReply({ channel: channelB })
    world.browser.session(world.account).takeControl()

    for (const opp of [a, b]) expect((await sendBlocked(opp)).reasons.join(' ')).toMatch(/under your control/)
    expect(publishCalls()).toBe(0)
  })

  it('does not let the budget of an account used by one product only spill over to the other product\'s own account', async () => {
    world = makeWorld({ settings: { limits: { perHour: 1, perDay: 5 } } })
    const productB = world.addProduct('Second product')
    const ownAccount = world.addAccount({ label: 'Own login', identity: 'other_acc', productId: productB.id })
    const channelB = world.addChannel({ productId: productB.id, accountId: ownAccount.id, target: 'r/own_login' })

    expect((await sending().send((await world.readyReply()).id)).state).toBe('confirmed')
    expect((await sending().send((await world.readyReply({ channel: channelB })).id)).state).toBe('confirmed')
  })
})

describe('the owner API surfaces the gate\'s reasons', () => {
  it('opportunities.send reports a blocked send as send_blocked with the explanation', async () => {
    world = makeWorld()
    const opp = await world.readyReply()
    world.connector.addComment('d1', { externalId: 'manual', parentExternalId: commentOf(opp).externalId, author: 'brand_account' })

    await expect(world.core.router.call('opportunities.send', { id: opp.id })).rejects.toMatchObject({ code: 'send_blocked', message: expect.stringMatching(/already replied/) })
  })

  it('opportunities.send returns the card with the confirmed action', async () => {
    world = makeWorld()
    const opp = await world.readyReply()
    const card = await world.core.router.call('opportunities.send', { id: opp.id })
    expect(card.opportunity.state).toBe('confirmed')
    expect(card.lastAction?.resultUrl).toMatch(/published/)
  })

  it('opportunities.reconcile returns the updated card', async () => {
    world = makeWorld()
    world.connector.publishScript.push({ kind: 'unknown', visible: true })
    const opp = await world.readyReply()
    await world.core.router.call('opportunities.send', { id: opp.id })
    const card = await world.core.router.call('opportunities.reconcile', { id: opp.id })
    expect(card.opportunity.state).toBe('confirmed')
  })
})
