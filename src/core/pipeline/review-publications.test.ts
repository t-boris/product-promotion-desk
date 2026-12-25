// The owner's own publications: written, suggested, scheduled (REQ-003 criterion 5) and deleted for good.

import { afterEach, describe, expect, it } from 'vitest'
import type { Opportunity } from '../../shared/types'
import { att, draftRowsOf, imageFile } from './review-fixture'
import { closeWorld, makeClaim, makeWorld, type World } from './test-fixture'

let world: World
afterEach(async () => {
  await closeWorld(world)
})

const draftRows = (opp: Opportunity) => draftRowsOf(world, opp)

describe('standalone publications (REQ-003 criterion 5)', () => {
  it('publications.create stores the owner\'s draft in the draft state and never as approved', async () => {
    world = makeWorld()
    const card = await world.core.router.call('publications.create', { channelId: world.channel.id, draft: { title: ' Launch ', text: ' We launched ', link: 'https://natalmystic.com' } })
    expect(card.opportunity.kind).toBe('standalone')
    expect(card.opportunity.state).toBe('draft')
    expect(card.opportunity.commentId).toBeNull()
    expect(card.draft).toMatchObject({ title: 'Launch', text: 'We launched', link: 'https://natalmystic.com', author: 'user' })
    expect(card.approval).toBeNull()
    expect(card.channelTarget).toBe(world.channel.target)
  })

  it('writes "Draft written for <target>" to the log, with no draft text and nothing for later edits (BUG-066)', async () => {
    world = makeWorld()
    const written = () => world.core.log.list(50).filter((e) => /^Draft written for /.test(e.message))
    const created = await world.core.router.call('publications.create', { channelId: world.channel.id, draft: { title: 'Launch', text: 'We launched the secret thing' } })

    expect(written()).toHaveLength(1)
    expect(written()[0]).toMatchObject({ level: 'info', source: 'pipeline', message: `Draft written for ${world.channel.target}`, channelId: world.channel.id })
    expect(world.core.log.list(50).some((e) => /secret thing|Launch/.test(e.message))).toBe(false)

    // Editing the draft again and again is not a step of the launch path: no entry per edit.
    await world.core.router.call('opportunities.saveDraft', { id: created.opportunity.id, draft: { text: 'Another version' } })
    expect(written()).toHaveLength(1)
  })

  it('writes nothing to the log when the publication is refused (BUG-066)', async () => {
    world = makeWorld()
    await expect(world.core.router.call('publications.create', { channelId: world.channel.id, draft: { text: '' } })).rejects.toMatchObject({ code: 'invalid_input' })
    expect(world.core.log.list(50).some((e) => /^Draft written for /.test(e.message))).toBe(false)
  })

  it('rejects an empty publication but accepts one that is only a link or only an image', async () => {
    world = makeWorld()
    await expect(world.core.router.call('publications.create', { channelId: world.channel.id, draft: { text: '' } })).rejects.toMatchObject({ code: 'invalid_input' })
    const link = await world.core.router.call('publications.create', { channelId: world.channel.id, draft: { text: '', link: 'https://natalmystic.com' } })
    expect(link.draft?.link).toBe('https://natalmystic.com')
    const image = await world.core.router.call('publications.create', { channelId: world.channel.id, draft: { text: 'x', attachments: [att(imageFile('only.png'))] } })
    expect(image.draft?.attachments).toHaveLength(1)
  })

  it('is always approved by the owner, and the approval is bound to the channel as its destination', async () => {
    world = makeWorld({ mode: 'auto', settings: { autoCategories: ['thanks', 'faq'] } })
    const created = await world.core.router.call('publications.create', { channelId: world.channel.id, draft: { title: 'Hi', text: 'There' } })
    const card = await world.core.router.call('opportunities.approve', { id: created.opportunity.id })
    expect(card.approval?.approvedBy).toBe('user')
    expect(card.approval?.destination).toBe(world.channel.url)
    expect(card.opportunity.state).toBe('ready')
  })

  it('suggest asks the AI with the approved knowledge and saves a labelled draft with its basis', async () => {
    world = makeWorld()
    world.engine.on('draft.publication', JSON.stringify({ topic: 'Charts', title: 'How charts work', text: 'A natal chart is built from your birth date, time and place.', link: 'https://natalmystic.com', rationale: 'from c1', usedClaimIds: ['c1'] }))

    const card = await world.core.router.call('publications.suggest', { channelId: world.channel.id })

    expect(world.engine.calls.map((c) => c.label)).toEqual(['draft.publication'])
    expect(card.opportunity.kind).toBe('standalone')
    expect(card.opportunity.state).toBe('draft')
    expect(card.opportunity.reason).toMatch(/Suggested topic: Charts/)
    expect(card.draft).toMatchObject({ author: 'ai', title: 'How charts work', knowledgeVersionId: 'pv-1', usedClaimLineageIds: ['lin-c1'] })
    expect(card.approval).toBeNull()
    expect(world.connector.published).toHaveLength(0)
  })

  it('suggest refuses without approved knowledge, with an unavailable AI, with garbage, and with an unsafe suggestion', async () => {
    world = makeWorld()
    world.knowledge.approved = []
    await expect(world.core.router.call('publications.suggest', { channelId: world.channel.id })).rejects.toMatchObject({ code: 'no_knowledge' })

    world.knowledge.approved = [makeClaim('c1', 'Natal Mystic builds a natal chart from your birth date, time and place.')]
    world.engine.installed = false
    await expect(world.core.router.call('publications.suggest', { channelId: world.channel.id })).rejects.toMatchObject({ code: 'ai_unavailable' })

    world.engine.installed = true
    world.engine.on('draft.publication', 'no json here')
    await expect(world.core.router.call('publications.suggest', { channelId: world.channel.id })).rejects.toMatchObject({ code: 'ai_invalid' })

    world.engine.on('draft.publication', JSON.stringify({ topic: 'Promo', title: 'Big sale', text: 'Everything is 50% off, free for a week!', link: null, rationale: 'x', usedClaimIds: ['c1'] }))
    await expect(world.core.router.call('publications.suggest', { channelId: world.channel.id })).rejects.toMatchObject({ code: 'blocked', message: expect.stringMatching(/discount/) })
    world.engine.on('draft.publication', JSON.stringify({ topic: 'Generic', title: 'Hello', text: 'We are great.', link: null, rationale: 'x', usedClaimIds: [] }))
    await expect(world.core.router.call('publications.suggest', { channelId: world.channel.id })).rejects.toMatchObject({ code: 'blocked', message: expect.stringMatching(/approved claim/) })

    expect(world.core.db.prepare('SELECT COUNT(*) c FROM opportunities').pluck().get()).toBe(0)
  })

  it('schedule sets and clears the planned time without approving anything', async () => {
    world = makeWorld()
    const created = await world.core.router.call('publications.create', { channelId: world.channel.id, draft: { title: 'T', text: 'B' } })
    const at = '2026-12-01T09:30:00+02:00'

    const scheduled = await world.core.router.call('publications.schedule', { id: created.opportunity.id, at })
    expect(scheduled.opportunity.scheduledAt).toBe('2026-12-01T07:30:00.000Z')
    expect(scheduled.opportunity.state).toBe('draft')
    expect(scheduled.approval).toBeNull()

    const cleared = await world.core.router.call('publications.schedule', { id: created.opportunity.id, at: null })
    expect(cleared.opportunity.scheduledAt).toBeNull()
  })

  it('schedule rejects an invalid date and a publication that is already sent, and takes a reply like a post (DEC-053)', async () => {
    world = makeWorld()
    const created = await world.core.router.call('publications.create', { channelId: world.channel.id, draft: { title: 'T', text: 'B' } })
    await expect(world.core.router.call('publications.schedule', { id: created.opportunity.id, at: 'next tuesday' })).rejects.toMatchObject({ code: 'invalid_input' })

    const reply = await world.newOpportunity()
    expect((await world.core.router.call('publications.schedule', { id: reply.id, at: '2026-12-01T10:00:00Z' })).opportunity.scheduledAt).toBe('2026-12-01T10:00:00.000Z')

    await world.core.router.call('opportunities.approve', { id: created.opportunity.id })
    await world.sending.send(created.opportunity.id)
    await expect(world.core.router.call('publications.schedule', { id: created.opportunity.id, at: null })).rejects.toMatchObject({ code: 'invalid_state' })
  })
})

describe('opportunities.purge: a deleted post of the owner\'s is deleted for good', () => {
  const create = async (): Promise<Opportunity> => (await world.core.router.call('publications.create', { channelId: world.channel.id, draft: { title: 'Launch', text: 'We launched' } })).opportunity
  const count = (table: string): number => (world.core.db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n
  /** An attempt of the post, with the draft and approval it needs, in the state given. */
  function attempt(opp: Opportunity, state: 'failed' | 'unknown' | 'confirmed'): void {
    const now = world.core.clock.now().toISOString()
    const draft = world.core.repos.latestDraft(opp.id)!
    const approval = world.store.insertApproval({ draftId: draft.id, contentHash: 'h', accountId: world.account.id, identity: null, destination: 'd', approvedBy: 'user', ruleId: null })
    world.core.db
      .prepare(
        "INSERT INTO send_actions (id, opportunity_id, draft_id, approval_id, content_hash, account_id, destination, state, attempted_at, authorization_basis) VALUES (?, ?, ?, ?, 'h', ?, 'd', ?, ?, 'user')"
      )
      .run(`sa-${state}`, opp.id, draft.id, approval.id, world.account.id, state, now)
  }

  it('removes a deleted post with its drafts and approvals, and tells the lists', async () => {
    world = makeWorld()
    const opp = await create()
    await world.core.router.call('opportunities.saveDraft', { id: opp.id, draft: { text: 'Another version' } })
    await world.core.router.call('opportunities.approve', { id: opp.id })
    await world.core.router.call('opportunities.reject', { id: opp.id })
    expect(draftRows(opp)).toHaveLength(2)

    expect(await world.core.router.call('opportunities.purge', { id: opp.id })).toEqual({ id: opp.id })
    expect(count('opportunities')).toBe(0)
    expect(count('drafts')).toBe(0)
    expect(count('approvals')).toBe(0)
    expect(await world.core.router.call('opportunities.list', {})).toEqual([])
    expect(world.core.log.list(50).some((e) => /deleted for good/.test(e.message))).toBe(true)
    // The log says that it happened, never what the post said.
    expect(world.core.log.list(50).some((e) => /Another version|We launched/.test(e.message))).toBe(false)
  })

  it('removes the attempts that did not go out together with the post', async () => {
    world = makeWorld()
    const opp = await create()
    attempt(opp, 'failed')
    world.store.updateOpportunity(opp.id, { state: 'cancelled', reason: 'Rejected by the owner' })
    await world.core.router.call('opportunities.purge', { id: opp.id })
    expect(count('send_actions')).toBe(0)
    expect(count('opportunities')).toBe(0)
  })

  it('leaves the other posts alone', async () => {
    world = makeWorld()
    const gone = await create()
    const kept = await create()
    await world.core.router.call('opportunities.reject', { id: gone.id })
    await world.core.router.call('opportunities.purge', { id: gone.id })
    expect((await world.core.router.call('opportunities.list', {})).map((c) => c.opportunity.id)).toEqual([kept.id])
    expect(draftRows(kept)).toHaveLength(1)
  })

  it('refuses a post that is not deleted yet', async () => {
    world = makeWorld()
    const opp = await create()
    await expect(world.core.router.call('opportunities.purge', { id: opp.id })).rejects.toMatchObject({ code: 'invalid_state' })
    expect(count('opportunities')).toBe(1)
  })

  it.each(['unknown', 'confirmed'] as const)('refuses a post with a send that is %s: the record of it stays', async (state) => {
    world = makeWorld()
    const opp = await create()
    attempt(opp, state)
    world.store.updateOpportunity(opp.id, { state: 'cancelled', reason: 'Rejected by the owner' })
    await expect(world.core.router.call('opportunities.purge', { id: opp.id })).rejects.toMatchObject({ code: 'invalid_state' })
    expect(count('opportunities')).toBe(1)
    expect(count('send_actions')).toBe(1)
  })

  it('refuses a rejected reply: only the owner\'s own posts are deleted for good', async () => {
    world = makeWorld()
    const reply = await world.readyReply()
    await world.core.router.call('opportunities.reject', { id: reply.id })
    await expect(world.core.router.call('opportunities.purge', { id: reply.id })).rejects.toMatchObject({ code: 'invalid_state' })
    expect(count('opportunities')).toBe(1)
  })

  it('frees the notes a post was written from, and removes a group left with no post', async () => {
    world = makeWorld()
    const opp = await create()
    const now = world.core.clock.now().toISOString()
    world.core.db.prepare('INSERT INTO product_updates (id, product_id, text, created_at, used_in_opportunity_id) VALUES (?, ?, ?, ?, ?)').run('note-1', world.product.id, 'We shipped it', now, opp.id)
    world.core.db.prepare("INSERT INTO post_groups (id, product_id, master_json, created_at) VALUES (?, ?, '{}', ?)").run('grp-1', world.product.id, now)
    world.core.db.prepare('UPDATE opportunities SET group_id = ? WHERE id = ?').run('grp-1', opp.id)
    await world.core.router.call('opportunities.reject', { id: opp.id })
    await world.core.router.call('opportunities.purge', { id: opp.id })
    expect(world.core.db.prepare('SELECT used_in_opportunity_id AS u FROM product_updates WHERE id = ?').get('note-1')).toEqual({ u: null })
    expect(count('post_groups')).toBe(0)
  })
})
